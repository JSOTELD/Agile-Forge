import fs from 'node:fs';
import path from 'node:path';
import type { AgileDatabase } from '../db/database.js';
import { CAPABILITIES, DomainError } from '../domain/types.js';
import type { HttpDeps } from './server.js';
import { parseFrontmatterFile } from '../services/StandardsCatalog.js';

function getSetting(adb: AgileDatabase, key: string, fallback: any = null): any {
  const row = adb.db.prepare('SELECT value_json FROM settings WHERE key = ?').get(key) as any;
  if (!row) return fallback;
  try { return JSON.parse(row.value_json); } catch { return fallback; }
}

function setSetting(adb: AgileDatabase, key: string, value: unknown): void {
  adb.db
    .prepare("INSERT INTO settings (key, value_json, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = CURRENT_TIMESTAMP")
    .run(key, JSON.stringify(value));
}

function loadSkillsCatalog(rootDir: string) {
  const dir = path.join(rootDir, 'skills');
  if (!fs.existsSync(dir)) return [];
  const out: any[] = [];
  for (const name of fs.readdirSync(dir).sort()) {
    const file = path.join(dir, name, 'SKILL.md');
    if (!fs.existsSync(file)) continue;
    try {
      const { meta } = parseFrontmatterFile(file);
      out.push({
        id: String(meta.name || name),
        name: String(meta.title || meta.name || name),
        level: String(meta.level || 'Principal'),
        category: String(meta.category || 'general'),
        desc: String(meta.description || `Skill ${name}`),
        tags: Array.isArray(meta.tags) ? meta.tags : [String(meta.category || 'general')],
        status: String(meta.status || 'active'),
        is_custom: meta.status === 'draft',
      });
    } catch { /* ignore */ }
  }
  return out;
}

function loadModelsConfig(rootDir: string) {
  const file = path.join(rootDir, 'config', 'models.json');
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return { providers: {}, defaults: {} };
  }
}

export function buildFullState(deps: HttpDeps, adb: AgileDatabase) {
  const { cfg, tasks, extras, roles } = deps;
  const projects = tasks.listProjects().projects as any[];
  const currentProject = tasks.getActiveProject();
  const activeId = currentProject.id;

  const sprintStatus = extras.getSprintStatus(activeId);
  const fullTasks = tasks.listTasks({ project: activeId, compact: false });
  const decisions = extras.listDecisions(activeId, 20).decisions;
  const meetings = extras.listMeetings(activeId, 15, false).meetings;
  const recentEvents = extras.getActivity(activeId, 30).events;
  const chatMessages = deps.director.listMessages(40).messages;
  const skillsCatalog = loadSkillsCatalog(cfg.rootDir);

  const dbRoles = adb.db.prepare('SELECT * FROM roles ORDER BY id ASC').all() as any[];
  const rolesOut = dbRoles.map((r) => {
    const def = roles.get(r.id);
    return {
      id: r.id,
      name: r.name,
      alias: r.alias || def?.alias || r.id,
      avatar: r.avatar || def?.avatar || '🤖',
      ai_provider: r.ai_provider || 'anthropic',
      ai_model: r.ai_model || '',
      description: r.description || def?.description || '',
      specialty: r.specialty || def?.specialty || '',
      assigned_skills: (() => { try { return JSON.parse(r.assigned_skills_json || '[]'); } catch { return []; } })(),
      capabilities: def?.capabilities || ['can_claim_tasks', 'can_submit_evidence'],
      standards: def?.standards || [],
      pack: def?.pack || 'core',
    };
  });

  const modelsCatalog = loadModelsConfig(cfg.rootDir);
  const aiEngine = getSetting(adb, 'ai_engine', {
    provider: 'anthropic',
    model: 'claude-sonnet-4-6',
    api_keys_configured: {
      anthropic: Boolean(process.env.ANTHROPIC_API_KEY),
      google: Boolean(process.env.GEMINI_API_KEY),
      openai: Boolean(process.env.OPENAI_API_KEY),
      deepseek: Boolean(process.env.DEEPSEEK_API_KEY),
    },
    models_catalog: modelsCatalog,
  });
  aiEngine.models_catalog = modelsCatalog;

  const localAi = getSetting(adb, 'local_ai', {
    enabled: false,
    runtime: 'ollama',
    model: null,
    num_ctx: 8192,
    detected: false,
    available: false,
    runtimes: [],
    last_checked: null,
  });

  const jurisdiction = getSetting(adb, 'jurisdiction', {
    country_code: 'PE',
    country_name: 'Perú',
    flag: '🇵🇪',
    regulations: ['Ley N° 29733 (Protección de Datos Personales)', 'ISO/IEC 27701', 'ISO/IEC 42001'],
  });

  const uiPreferences = getSetting(adb, 'ui_preferences', { theme: 'obsidian', lang: 'es' });
  const uxHeuristics = getSetting(adb, 'ux_heuristics_evaluation', null);
  const humanSignoffSetting = getSetting(adb, 'human_signoff', { default: true, projects: {} });

  return {
    org_name: 'AgileForge v4',
    active_workspace: currentProject.path || '.',
    projects,
    current_project: currentProject,
    jurisdiction,
    ai_engine: aiEngine,
    local_ai: localAi,
    decisions,
    sprint: sprintStatus.sprint || { id: 'SPR-001', number: 1, name: 'Sprint 1', goal: '', days_remaining: 14, velocity_points: 0, status: 'active', budget_usd: 0 },
    available_skills_pool: skillsCatalog.map((s) => s.id),
    skills_catalog: skillsCatalog,
    roles: rolesOut,
    role_registry: { capabilities: CAPABILITIES, problems: roles.errors },
    tasks: fullTasks,
    chat_messages: chatMessages,
    ui_preferences: uiPreferences,
    ux_heuristics: uxHeuristics,
    meetings,
    recent_events: recentEvents,
    costs_summary: {
      calls: sprintStatus.costs_summary.calls,
      input_tokens: 0,
      output_tokens: 0,
      total_tokens: sprintStatus.costs_summary.total_tokens,
      total_cost_usd: sprintStatus.costs_summary.total_cost_usd,
      by_agent: [],
    },
    human_signoff: {
      enabled: tasks.isHumanSignoffEnabled(activeId),
      settings: humanSignoffSetting,
    },
  };
}

export async function handleTasksPhpAction(action: string, input: any, deps: HttpDeps, adb: AgileDatabase): Promise<any> {
  const { tasks, extras, bitacora, llm, director, bus } = deps;
  const client = String(input.client || 'web');

  switch (action) {
    case 'graph_health':
      return { success: true, ...bitacora.getGraphHealth() };
    case 'sync_bitacora':
      return { success: true, ...bitacora.sync({ dryRun: Boolean(input.dry_run), projectId: input.project_id }) };
    case 'list_projects':
      return { success: true, ...tasks.listProjects() };
    case 'create_project':
      return { success: true, ...tasks.createProject(String(input.name || ''), String(input.path || '.')) };
    case 'switch_project':
      return { success: true, ...tasks.switchProject(String(input.project_id || '')) };
    case 'update_workspace': {
      const p = String(input.path || input.workspace || '.').trim() || '.';
      const cur = tasks.getActiveProject();
      adb.db.prepare('UPDATE projects SET path = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(p, cur.id);
      return { success: true, active_workspace: p };
    }
    case 'create_task':
      return { success: true, task: tasks.createTask({ ...input, client }) };
    case 'update_task': {
      const id = String(input.task_id || input.id || '');
      const f = typeof input.fields === 'object' && input.fields ? input.fields : input;
      const cur = tasks.getTask(id);
      const title = f.title !== undefined ? String(f.title).trim() : cur.title;
      const assigned = f.assigned_to !== undefined ? String(f.assigned_to).trim() : cur.assigned_to;
      const priority = f.priority !== undefined ? String(f.priority).trim() : cur.priority;
      const pts = f.story_points !== undefined ? Number(f.story_points) : cur.story_points;
      const status = f.status !== undefined ? String(f.status).trim() : cur.status;
      const story = f.user_story !== undefined ? String(f.user_story) : cur.user_story;
      const dod = f.dod !== undefined ? String(f.dod) : cur.dod;
      const desc = f.description !== undefined ? String(f.description) : cur.description;
      adb.db
        .prepare('UPDATE tasks SET title = ?, assigned_to = ?, priority = ?, story_points = ?, status = ?, user_story = ?, dod = ?, description = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
        .run(title, assigned, priority, pts, status, story, dod, desc, id);
      bus.emit('task_status_changed', { task_id: id });
      return { success: true, task: tasks.getTask(id) };
    }
    case 'delete_task': {
      const id = String(input.task_id || '');
      if (client !== 'web' || !input.confirm) throw new DomainError('Eliminar una historia requiere confirmación desde el tablero', 403);
      adb.db.prepare('DELETE FROM tasks WHERE id = ?').run(id);
      adb.db.prepare('DELETE FROM file_leases WHERE task_id = ?').run(id);
      bus.emit('task_status_changed', { task_id: id });
      return { success: true, deleted: id };
    }
    case 'update_task_status':
    case 'update_status':
      return { success: true, ...tasks.updateTaskStatus(String(input.task_id || input.id || ''), input.status, input.note, input.role_key || input.role, client) };
    case 'claim_task':
      return { success: true, ...tasks.claimTask(String(input.task_id || ''), String(input.role_key || input.role || ''), client) };
    case 'add_comment':
      return { success: true, ...tasks.addComment(String(input.task_id || ''), { ...input, client }) };
    case 'submit_for_review':
      return { success: true, ...tasks.submitForReview(String(input.task_id || ''), { ...(input.evidence || input), role_key: input.role_key || 'backend_architect', client }) };
    case 'review_task':
      return { success: true, ...tasks.reviewTask(String(input.task_id || ''), { ...input, client }) };
    case 'record_decision':
      return { success: true, ...extras.recordDecision(input) };
    case 'get_sprint_status':
      return { success: true, ...extras.getSprintStatus(input.project_id) };
    case 'start_sprint':
      return { success: true, ...extras.startSprint(input) };
    case 'update_sprint_budget': {
      const budget = Math.max(0, Number(input.budget_usd ?? 0));
      const pid = tasks.getActiveProject().id;
      adb.db.prepare("UPDATE sprints SET budget_usd = ?, updated_at = CURRENT_TIMESTAMP WHERE project_id = ? AND status = 'active'").run(budget, pid);
      return { success: true, budget_usd: budget };
    }
    case 'toggle_human_signoff':
    case 'update_human_signoff':
      return { success: true, ...tasks.setHumanSignoff(Boolean(input.enabled), input.project_id) };
    case 'save_ui_preferences':
      setSetting(adb, 'ui_preferences', input.preferences || input);
      return { success: true };
    case 'save_ux_heuristics':
      setSetting(adb, 'ux_heuristics_evaluation', input.evaluation || input);
      return { success: true };
    case 'update_jurisdiction':
      setSetting(adb, 'jurisdiction', input.jurisdiction || input);
      return { success: true };
    case 'update_agent_skills': {
      const roleId = String(input.role_id || '');
      const skills = Array.isArray(input.skills) ? input.skills : [];
      adb.db.prepare('UPDATE roles SET assigned_skills_json = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(JSON.stringify(skills), roleId);
      return { success: true, role_id: roleId, skills };
    }
    case 'update_role_engine': {
      const roleId = String(input.role_id || '');
      adb.db.prepare('UPDATE roles SET ai_provider = ?, ai_model = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(String(input.ai_provider || ''), String(input.ai_model || ''), roleId);
      return { success: true, role_id: roleId };
    }
    case 'update_ai_engine':
    case 'save_ai_engine_settings': {
      const cur = getSetting(adb, 'ai_engine', {});
      const next = { ...cur, ...input };
      delete next.action;
      setSetting(adb, 'ai_engine', next);
      return { success: true, ai_engine: next };
    }
    case 'detect_local_ai': {
      const det = await llm.detectLocalAi();
      const cur = getSetting(adb, 'local_ai', {});
      const next = { ...cur, detected: true, available: det.available, runtime: det.runtime, runtimes: det.available ? [{ id: 'ollama', url: det.url, models: det.models }] : [], model: cur.model || det.models[0] || null, last_checked: new Date().toISOString() };
      setSetting(adb, 'local_ai', next);
      return { success: true, local_ai: next };
    }
    case 'toggle_local_ai':
    case 'update_local_ai':
    case 'update_local_ai_settings': {
      const cur = getSetting(adb, 'local_ai', {});
      const next = { ...cur, ...input };
      delete next.action;
      setSetting(adb, 'local_ai', next);
      return { success: true, local_ai: next };
    }
    case 'director_instruction':
      return { success: true, ...(await director.runInstruction(String(input.instruction || ''))) };
    case 'send_chat':
    case 'send_chat_message':
      return { success: true, ...(await director.askAgent(String(input.target_role || input.role_id || 'director'), String(input.message || input.text || ''))) };
    case 'start_meeting':
    case 'meeting_begin':
      return { success: true, ...extras.startMeeting(input) };
    case 'add_meeting_turn':
    case 'meeting_turn':
      return { success: true, ...extras.addMeetingTurn(String(input.meeting_id || ''), input) };
    case 'close_meeting':
    case 'meeting_conclude':
      return { success: true, ...extras.closeMeeting(String(input.meeting_id || ''), { summary: input.summary, resolution: String(input.resolution || 'Reunión cerrada'), action_items: input.action_items }) };
    case 'list_memories':
      return { success: true, ...extras.listMemories(input) };
    case 'save_memory':
      return { success: true, ...extras.remember(input) };
    case 'toggle_memory':
      return { success: true, ...extras.forget(String(input.memory_id || input.id || ''), false) };
    case 'delete_memory':
      return { success: true, ...extras.forget(String(input.memory_id || input.id || ''), true) };
    default:
      throw new DomainError(`Acción '${action}' aún no migrada en el puente v4`, 501);
  }
}
