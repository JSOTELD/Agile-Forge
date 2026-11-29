import crypto from 'node:crypto';
import type { AgileDatabase } from '../db/database.js';
import { DomainError } from '../domain/types.js';
import type { EventBus } from './EventBus.js';
import type { RoleRegistry } from './RoleRegistry.js';
import type { TaskService } from './TaskService.js';

export class BoardExtrasService {
  constructor(
    private readonly adb: AgileDatabase,
    private readonly tasks: TaskService,
    private readonly roles: RoleRegistry,
    private readonly bus: EventBus
  ) {}

  private get db() {
    return this.adb.db;
  }

  private nextId(table: 'decisions' | 'meetings', prefix: string): string {
    const rows = this.db.prepare(`SELECT id FROM ${table} WHERE id LIKE ?`).all(`${prefix}%`) as { id: string }[];
    let max = 0;
    const re = new RegExp(`^${prefix}(\\d+)$`);
    for (const r of rows) {
      const m = r.id.match(re);
      if (m) max = Math.max(max, Number(m[1]));
    }
    return `${prefix}${String(max + 1).padStart(3, '0')}`;
  }

  // ── Sprints ───────────────────────────────────────────────────────
  public getSprintStatus(projectId?: string) {
    const pid = projectId?.trim() || this.tasks.getActiveProject().id;
    const sprint = this.db.prepare("SELECT * FROM sprints WHERE project_id = ? AND status = 'active' ORDER BY number DESC LIMIT 1").get(pid) as any;
    const allTasks = this.tasks.listTasks({ project: pid, compact: true });
    const points_by_status: Record<string, number> = { backlog: 0, en_progreso: 0, revision: 0, completada: 0 };
    const counts_by_status: Record<string, number> = { backlog: 0, en_progreso: 0, revision: 0, completada: 0 };
    let total_points = 0;
    for (const t of allTasks) {
      total_points += t.story_points;
      if (t.status in points_by_status) {
        points_by_status[t.status] += t.story_points;
        counts_by_status[t.status] += 1;
      }
    }
    const completed_points = points_by_status.completada;
    const progress_percent = total_points ? Math.round((completed_points / total_points) * 100) : 0;
    const sprintId = sprint?.id || 'default';
    const usage = this.db
      .prepare('SELECT COUNT(*) as calls, COALESCE(SUM(total_tokens), 0) as total_tokens, COALESCE(SUM(estimated_cost_usd), 0) as total_cost_usd FROM ai_token_usage WHERE sprint_id = ?')
      .get(sprintId) as any;

    return {
      sprint: sprint || null,
      total_tasks: allTasks.length,
      total_points,
      completed_points,
      progress_percent,
      points_by_status,
      counts_by_status,
      costs_summary: { calls: Number(usage.calls), total_tokens: Number(usage.total_tokens), total_cost_usd: Number(usage.total_cost_usd) },
    };
  }

  public startSprint(input: { name: string; goal?: string; days_remaining?: number; velocity_points?: number; project_id?: string }) {
    const name = input.name.trim();
    if (name.length < 3 || name.length > 200) throw new DomainError('El nombre del sprint debe tener 3..200 caracteres', 422);
    const pid = input.project_id?.trim() || this.tasks.getActiveProject().id;
    const sprint = this.adb.transaction(() => {
      const last = this.db.prepare('SELECT COALESCE(MAX(number), 0) as n FROM sprints WHERE project_id = ?').get(pid) as { n: number };
      const nextNum = Number(last.n) + 1;
      const id = `SPR-${pid === 'default' ? '' : `${pid}-`}${String(nextNum).padStart(3, '0')}`;
      this.db.prepare("UPDATE sprints SET status = 'closed', updated_at = CURRENT_TIMESTAMP WHERE project_id = ? AND status = 'active'").run(pid);
      this.db
        .prepare("INSERT INTO sprints (id, project_id, number, name, goal, days_remaining, velocity_points, status) VALUES (?, ?, ?, ?, ?, ?, ?, 'active')")
        .run(id, pid, nextNum, name, input.goal || '', input.days_remaining ?? 14, input.velocity_points ?? 0);
      return this.db.prepare('SELECT * FROM sprints WHERE id = ?').get(id);
    });
    this.bus.emit('sprint_started', { project_id: pid, payload: { sprint } });
    return { sprint };
  }

  // ── Decisions (ADR) ───────────────────────────────────────────────
  public listDecisions(projectId?: string, limit = 10) {
    const cap = Math.max(1, Math.min(100, limit));
    if (projectId?.trim()) {
      const decisions = this.db.prepare('SELECT * FROM decisions WHERE project_id = ? ORDER BY created_at DESC LIMIT ?').all(projectId.trim(), cap);
      return { count: decisions.length, decisions };
    }
    const decisions = this.db.prepare('SELECT * FROM decisions ORDER BY created_at DESC LIMIT ?').all(cap);
    return { count: decisions.length, decisions };
  }

  public recordDecision(input: { title: string; context: string; decision: string; consequences?: string; status?: string; code?: string; project_id?: string }) {
    const pid = input.project_id?.trim() || this.tasks.getActiveProject().id;
    const dec = this.adb.transaction(() => {
      const id = this.nextId('decisions', 'ADR-');
      const code = input.code?.trim() || id;
      this.db
        .prepare('INSERT INTO decisions (id, project_id, code, title, context, decision, consequences, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(id, pid, code, input.title.trim(), input.context.trim(), input.decision.trim(), (input.consequences || '').trim(), input.status || 'accepted');
      return this.db.prepare('SELECT * FROM decisions WHERE id = ?').get(id);
    });
    this.bus.emit('decision_recorded', { project_id: pid, payload: { decision: dec } });
    return { decision: dec };
  }

  // ── Nodular Memories ──────────────────────────────────────────────
  public listMemories(filters: { project?: string; role?: string; node_type?: string; active_only?: boolean; limit?: number } = {}) {
    const pid = filters.project?.trim() || this.tasks.getActiveProject().id;
    const where = ['project_id = ?'];
    const params: any[] = [pid];
    if (filters.role?.trim()) {
      where.push("(role_id = ? OR role_id = 'all')");
      params.push(filters.role.trim());
    }
    if (filters.node_type?.trim()) {
      where.push('node_type = ?');
      params.push(filters.node_type.trim());
    }
    if (filters.active_only !== false) where.push('is_active = 1');
    const cap = Math.max(1, Math.min(100, filters.limit ?? 30));
    const memories = this.db
      .prepare(`SELECT * FROM agent_memories WHERE ${where.join(' AND ')} ORDER BY importance_score DESC, updated_at DESC LIMIT ?`)
      .all(...params, cap);
    return { count: memories.length, memories };
  }

  public getMemory(id: string) {
    const row = this.db.prepare('SELECT * FROM agent_memories WHERE id = ?').get(id);
    if (!row) throw new DomainError('Memoria no encontrada', 404);
    return { memory: row };
  }

  public remember(input: { id?: string; title: string; content: string; role_id?: string; node_type?: string; importance?: number; project_id?: string }) {
    const pid = input.project_id?.trim() || this.tasks.getActiveProject().id;
    const role = (input.role_id || 'all').trim();
    if (role !== 'all' && !this.roles.exists(role)) throw new DomainError(`Rol '${role}' no existe`, 422);
    const id = input.id?.trim() || `MEM-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const imp = Math.max(1, Math.min(10, Math.floor(input.importance ?? 5)));
    this.db
      .prepare(
        `INSERT INTO agent_memories (id, project_id, role_id, node_type, title, content_text, importance_score, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1)
         ON CONFLICT(id) DO UPDATE SET title = excluded.title, content_text = excluded.content_text, importance_score = excluded.importance_score, is_active = 1, updated_at = CURRENT_TIMESTAMP`
      )
      .run(id, pid, role, input.node_type || 'learning', input.title.trim(), input.content.trim(), imp);
    this.bus.emit('memory_saved', { project_id: pid, payload: { id } });
    return { memory: this.db.prepare('SELECT * FROM agent_memories WHERE id = ?').get(id) };
  }

  public forget(id: string, hardDelete = false) {
    const row = this.db.prepare('SELECT id FROM agent_memories WHERE id = ?').get(id);
    if (!row) throw new DomainError('Memoria no encontrada', 404);
    if (hardDelete) {
      this.db.prepare('DELETE FROM agent_memories WHERE id = ?').run(id);
      return { id, deleted: true };
    }
    this.db.prepare('UPDATE agent_memories SET is_active = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(id);
    return { id, is_active: false };
  }

  // ── Meetings ──────────────────────────────────────────────────────
  public listMeetings(projectId?: string, limit = 5, compact = true) {
    const cap = Math.max(1, Math.min(50, limit));
    const rows = (projectId?.trim()
      ? this.db.prepare('SELECT * FROM meetings WHERE project_id = ? ORDER BY created_at DESC LIMIT ?').all(projectId.trim(), cap)
      : this.db.prepare('SELECT * FROM meetings ORDER BY created_at DESC LIMIT ?').all(cap)) as any[];
    const meetings = rows.map((m) => ({
      id: m.id,
      project_id: m.project_id,
      title: m.title,
      type: m.type,
      participants: JSON.parse(m.participants_json || '[]'),
      summary: m.summary,
      resolution: m.resolution,
      closed_at: m.closed_at,
      turns: compact ? undefined : this.db.prepare('SELECT * FROM meeting_turns WHERE meeting_id = ? ORDER BY turn_index ASC').all(m.id),
    }));
    return { count: meetings.length, meetings };
  }

  public getMeeting(id: string) {
    const m = this.db.prepare('SELECT * FROM meetings WHERE id = ?').get(id) as any;
    if (!m) throw new DomainError('Reunión no encontrada', 404);
    const turns = this.db.prepare('SELECT * FROM meeting_turns WHERE meeting_id = ? ORDER BY turn_index ASC').all(id);
    return { meeting: { ...m, participants: JSON.parse(m.participants_json || '[]'), turns } };
  }

  public startMeeting(input: { title?: string; topic?: string; meeting_type?: string; type?: string; participants: string[]; project_id?: string }) {
    const title = (input.title || input.topic || '').trim();
    if (title.length < 3) throw new DomainError('title/topic obligatorio', 422);
    if (!Array.isArray(input.participants) || input.participants.length < 1) throw new DomainError('participants obligatorio', 422);
    for (const r of input.participants) if (!this.roles.exists(r)) throw new DomainError(`Rol participante '${r}' no existe`, 422);
    const pid = input.project_id?.trim() || this.tasks.getActiveProject().id;
    const meeting = this.adb.transaction(() => {
      const id = this.nextId('meetings', 'MEET-');
      this.db
        .prepare('INSERT INTO meetings (id, project_id, title, type, participants_json) VALUES (?, ?, ?, ?, ?)')
        .run(id, pid, title, input.meeting_type || input.type || 'daily', JSON.stringify(input.participants));
      return this.db.prepare('SELECT * FROM meetings WHERE id = ?').get(id);
    });
    this.bus.emit('meeting_started', { project_id: pid, payload: { meeting } });
    return { meeting };
  }

  public addMeetingTurn(meetingId: string, input: { role_id: string; statement: string; name?: string; avatar?: string; ai_model?: string }) {
    if (!this.roles.exists(input.role_id)) throw new DomainError(`Rol '${input.role_id}' no existe`, 422);
    const m = this.db.prepare('SELECT id, closed_at FROM meetings WHERE id = ?').get(meetingId) as any;
    if (!m) throw new DomainError('Reunión no encontrada', 404);
    if (m.closed_at) throw new DomainError('La reunión ya está cerrada y no admite más turnos', 409);
    const idx = ((this.db.prepare('SELECT COALESCE(MAX(turn_index), -1) as i FROM meeting_turns WHERE meeting_id = ?').get(meetingId) as any).i) + 1;
    const roleDef = this.roles.get(input.role_id)!;
    this.db
      .prepare('INSERT INTO meeting_turns (meeting_id, turn_index, role_id, name, avatar, statement, ai_model) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(meetingId, idx, input.role_id, input.name || roleDef.name, input.avatar || roleDef.avatar, input.statement.trim(), input.ai_model || null);
    this.bus.emit('meeting_turn', { payload: { meeting_id: meetingId, role_id: input.role_id, turn_index: idx } });
    return { meeting_id: meetingId, turn_index: idx };
  }

  public closeMeeting(meetingId: string, input: { summary?: string; resolution: string; action_items?: Array<Parameters<TaskService['createTask']>[0]> }) {
    const m = this.db.prepare('SELECT id, project_id, closed_at FROM meetings WHERE id = ?').get(meetingId) as any;
    if (!m) throw new DomainError('Reunión no encontrada', 404);
    this.db
      .prepare('UPDATE meetings SET summary = ?, resolution = ?, closed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
      .run((input.summary || '').trim(), input.resolution.trim(), meetingId);
    const createdTasks: any[] = [];
    if (Array.isArray(input.action_items) && input.action_items.length) {
      for (const ai of input.action_items) {
        createdTasks.push(this.tasks.createTask({ ...ai, project_id: m.project_id }));
      }
    }
    this.bus.emit('meeting_closed', { project_id: m.project_id, payload: { meeting_id: meetingId } });
    return { meeting_id: meetingId, closed: true, created_tasks: createdTasks.map((t) => t.id) };
  }

  // ── Activity ──────────────────────────────────────────────────────
  public getActivity(projectId?: string, limit = 30) {
    const pid = projectId?.trim() || this.tasks.getActiveProject().id;
    const cap = Math.max(1, Math.min(100, limit));
    const events = this.db
      .prepare('SELECT e.*, t.title as task_title FROM task_events e JOIN tasks t ON t.id = e.task_id WHERE t.project_id = ? ORDER BY e.id DESC LIMIT ?')
      .all(pid, cap);
    return { count: events.length, events };
  }
}
