import { McpServer, ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { toolsetEnabled, VERSION, type AppConfig } from '../config/env.js';
import { FIBONACCI, PRIORITIES, STATUSES } from '../domain/types.js';
import type { BoardExtrasService } from '../services/BoardExtrasService.js';
import type { DirectorService } from '../services/DirectorService.js';
import type { RoleRegistry } from '../services/RoleRegistry.js';
import type { StandardsCatalog } from '../services/StandardsCatalog.js';
import type { TaskService } from '../services/TaskService.js';

const READ_ONLY = { readOnlyHint: true, idempotentHint: true, openWorldHint: false } as const;
const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false } as const;
const WRITE_IDEM = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

const storyPoints = z.number().int().refine((n) => (FIBONACCI as readonly number[]).includes(n), {
  message: 'Usa Fibonacci: 1, 2, 3, 5, 8 o 13',
});

function ok(data: unknown) {
  const text = typeof data === 'string' ? data : JSON.stringify(data);
  if (data !== null && typeof data === 'object' && !Array.isArray(data)) {
    return { content: [{ type: 'text' as const, text }], structuredContent: data as Record<string, unknown> };
  }
  return { content: [{ type: 'text' as const, text }] };
}

async function run<T>(fn: () => T | Promise<T>) {
  try {
    return ok(await fn());
  } catch (e: any) {
    return { content: [{ type: 'text' as const, text: `Error: ${e?.message || String(e)}` }], isError: true };
  }
}

export interface McpDeps {
  cfg: AppConfig;
  tasks: TaskService;
  extras: BoardExtrasService;
  roles: RoleRegistry;
  standards: StandardsCatalog;
  director?: DirectorService;
}

export function createAgileForgeMcpServer(deps: McpDeps, mode: 'control' | 'vista' = 'control'): McpServer {
  const { cfg, tasks, extras, roles, standards, director } = deps;
  const server = new McpServer({ name: mode === 'vista' ? 'agileforge-vista' : 'agileforge', version: VERSION });
  const has = (g: Parameters<typeof toolsetEnabled>[1]) => toolsetEnabled(cfg, g);

  // ── Read tools (16 + connection_info = 17) ────────────────────────
  if (has('sprint') || has('tasks')) {
    server.registerTool('get_overview', {
      description: 'Panorama completo del proyecto en una llamada: sprint, tareas, reservas activas y decisiones.',
      inputSchema: { project: z.string().optional() },
      annotations: READ_ONLY,
    }, (a) => run(() => tasks.getOverview(a.project)));
  }

  if (has('sprint')) {
    server.registerTool('get_sprint_status', {
      description: 'Estado del sprint: objetivo, avance, puntos por columna y costos de IA.',
      inputSchema: { project: z.string().optional() },
      annotations: READ_ONLY,
    }, (a) => run(() => extras.getSprintStatus(a.project)));
  }

  if (has('tasks')) {
    server.registerTool('list_tasks', {
      description: 'Lista historias del tablero (compacto por defecto).',
      inputSchema: {
        status: z.enum(STATUSES).optional(),
        role: z.string().optional(),
        priority: z.enum(PRIORITIES).optional(),
        project: z.string().optional(),
        compact: z.boolean().default(true),
      },
      annotations: READ_ONLY,
    }, (a) => run(() => ({ tasks: tasks.listTasks(a) })));

    server.registerTool('get_task', {
      description: 'Detalle completo de una historia: criterios, DoD, dependencias, plan, handoff, git_meta, comentarios y eventos.',
      inputSchema: { task_id: z.string() },
      annotations: READ_ONLY,
    }, (a) => run(() => ({ task: tasks.getTask(a.task_id) })));

    server.registerTool('get_next_task', {
      description: 'Siguiente historia en backlog sin dependencias bloqueantes, ordenada por prioridad y antigüedad.',
      inputSchema: { role: z.string().optional(), project: z.string().optional() },
      annotations: READ_ONLY,
    }, (a) => run(() => tasks.getNextUnblockedTask(a.project, a.role)));

    server.registerTool('get_activity', {
      description: 'Actividad reciente del equipo (eventos del tablero).',
      inputSchema: { project: z.string().optional(), limit: z.number().int().min(1).max(100).default(30) },
      annotations: READ_ONLY,
    }, (a) => run(() => extras.getActivity(a.project, a.limit)));
  }

  if (has('meetings')) {
    server.registerTool('list_meetings', {
      description: 'Lista reuniones recientes del tablero.',
      inputSchema: { project: z.string().optional(), limit: z.number().int().min(1).max(50).default(5), compact: z.boolean().default(true) },
      annotations: READ_ONLY,
    }, (a) => run(() => extras.listMeetings(a.project, a.limit, a.compact)));

    server.registerTool('get_meeting', {
      description: 'Acta completa de una reunión con todos sus turnos.',
      inputSchema: { meeting_id: z.string() },
      annotations: READ_ONLY,
    }, (a) => run(() => extras.getMeeting(a.meeting_id)));
  }

  if (has('decisions')) {
    server.registerTool('list_decisions', {
      description: 'Decisiones de arquitectura (ADR) más recientes.',
      inputSchema: { project: z.string().optional(), limit: z.number().int().min(1).max(100).default(10) },
      annotations: READ_ONLY,
    }, (a) => run(() => extras.listDecisions(a.project, a.limit)));
  }

  if (has('memory')) {
    server.registerTool('list_memories', {
      description: 'Lista nodos de memoria nodular del proyecto.',
      inputSchema: {
        project: z.string().optional(),
        role: z.string().optional(),
        node_type: z.enum(['progress', 'decision', 'learning', 'scratchpad', 'domain']).optional(),
        active_only: z.boolean().default(true),
        limit: z.number().int().min(1).max(100).default(30),
      },
      annotations: READ_ONLY,
    }, (a) => run(() => extras.listMemories(a)));

    server.registerTool('get_memory', {
      description: 'Detalle completo de un nodo de memoria por ID.',
      inputSchema: { memory_id: z.string() },
      annotations: READ_ONLY,
    }, (a) => run(() => extras.getMemory(a.memory_id)));
  }

  if (has('search')) {
    server.registerTool('search_board', {
      description: 'Búsqueda rápida transversal en historias, memorias y decisiones.',
      inputSchema: {
        query: z.string().min(2),
        scope: z.enum(['all', 'tasks', 'memories', 'decisions']).default('all'),
        project: z.string().optional(),
        limit: z.number().int().min(1).max(50).default(15),
      },
      annotations: READ_ONLY,
    }, (a) => run(() => tasks.searchBoard(a.query, a.scope, a.project, a.limit)));
  }

  if (has('leases')) {
    server.registerTool('list_file_leases', {
      description: 'Lista reservas activas de archivos (file leases).',
      inputSchema: { project: z.string().optional(), task_id: z.string().optional() },
      annotations: READ_ONLY,
    }, (a) => run(() => tasks.listFileLeases(a.project, a.task_id)));
  }

  if (has('standards')) {
    server.registerTool('list_standards', {
      description: 'Lista estándares ISO y marcos de gobierno/ingeniería/marketing bajo demanda.',
      inputSchema: { role: z.string().optional(), query: z.string().optional() },
      annotations: READ_ONLY,
    }, (a) => run(() => {
      const list = standards.list(a.role, a.query);
      return { count: list.length, standards: list };
    }));

    server.registerTool('get_standard', {
      description: 'Obtiene controles clave, antipatrones y checklist accionable de un estándar por ID.',
      inputSchema: { standard_id: z.string().min(2) },
      annotations: READ_ONLY,
    }, (a) => run(() => {
      const std = standards.get(a.standard_id);
      if (!std) throw new Error(`Estándar '${a.standard_id}' no encontrado`);
      return { standard: std };
    }));
  }

  if (has('roles')) {
    server.registerTool('get_role_brief', {
      description: 'Brief oficial de un rol: capacidades, skills y estándares ISO de referencia.',
      inputSchema: { role_id: z.string() },
      annotations: READ_ONLY,
    }, (a) => run(() => {
      const r = roles.get(a.role_id);
      if (!r) throw new Error(`Rol '${a.role_id}' no encontrado`);
      return { brief: r };
    }));
  }

  server.registerTool('connection_info', {
    description: 'Diagnóstico del motor AgileForge v4 in-process (sin exponer tokens).',
    inputSchema: {},
    annotations: READ_ONLY,
  }, () => ok({
    engine: 'agileforge-v4-inprocess',
    version: VERSION,
    mode,
    toolsets: cfg.toolsetsRaw,
    db: 'node:sqlite (WAL)',
    roles_loaded: roles.all().length,
    standards_loaded: standards.list().length,
  }));

  // ── Write tools (24 en modo control + 2 engine opcionales) ────────
  if (mode === 'control') {
    if (has('tasks')) {
      server.registerTool('create_task', {
        description: 'Crea una historia en el backlog con dependencias opcionales (depends_on).',
        inputSchema: {
          title: z.string().min(3).max(200),
          assigned_to: z.string().default('project_manager'),
          user_story: z.string().optional(),
          dod: z.string().optional(),
          description: z.string().optional(),
          story_points: storyPoints.default(2),
          priority: z.enum(PRIORITIES).default('media'),
          depends_on: z.array(z.string().min(1)).optional(),
        },
        annotations: WRITE,
      }, (a) => run(() => ({ task: tasks.createTask(a) })));

      server.registerTool('import_prd', {
        description: 'Importa un lote de 1..30 historias resolviendo dependencias relativas (#0, #1...).',
        inputSchema: {
          tasks: z.array(z.object({
            title: z.string().min(3).max(200),
            assigned_to: z.string().default('project_manager'),
            user_story: z.string().optional(),
            dod: z.string().optional(),
            story_points: storyPoints.default(2),
            priority: z.enum(PRIORITIES).default('media'),
            depends_on: z.array(z.string().min(1)).optional(),
          })).min(1).max(30),
        },
        annotations: WRITE,
      }, (a) => run(() => tasks.batchCreate(a.tasks)));

      server.registerTool('claim_task', {
        description: 'Toma una historia (lock atómico, 409 si hay dependencias sin completar).',
        inputSchema: { task_id: z.string(), role_key: z.string() },
        annotations: WRITE,
      }, (a) => run(() => tasks.claimTask(a.task_id, a.role_key)));

      server.registerTool('heartbeat_task', {
        description: 'Renueva el lock de una historia en_progreso y extiende sus file leases.',
        inputSchema: { task_id: z.string(), role_key: z.string() },
        annotations: WRITE_IDEM,
      }, (a) => run(() => tasks.heartbeatTask(a.task_id, a.role_key)));

      server.registerTool('handoff_task', {
        description: 'Registra contrato de traspaso estructurado, libera lock y libera file leases.',
        inputSchema: {
          task_id: z.string(),
          from_role: z.string(),
          to_role: z.string().optional(),
          completed: z.string().min(5),
          remaining: z.string().min(5),
          files_touched: z.array(z.string()).optional(),
          contracts_changed: z.array(z.string()).optional(),
          commands_verified: z.array(z.string()).optional(),
          open_risks: z.array(z.string()).optional(),
        },
        annotations: WRITE,
      }, (a) => run(() => tasks.handoffTask(a.task_id, a)));

      server.registerTool('update_task_status', {
        description: 'Mueve una historia a backlog o en_progreso con nota (completar exige firma humana o QA).',
        inputSchema: {
          task_id: z.string(),
          status: z.enum(['backlog', 'en_progreso', 'revision']),
          note: z.string().min(3),
          role_key: z.string().optional(),
        },
        annotations: WRITE,
      }, (a) => run(() => tasks.updateTaskStatus(a.task_id, a.status, a.note, a.role_key)));

      server.registerTool('add_comment', {
        description: 'Añade un comentario o reporte de avance a una historia.',
        inputSchema: { task_id: z.string(), role: z.string().default('project_manager'), content: z.string().min(1).max(5000) },
        annotations: WRITE,
      }, (a) => run(() => tasks.addComment(a.task_id, a)));

      server.registerTool('submit_plan', {
        description: 'Plan Approval Gate: registra plan técnico previo a implementar.',
        inputSchema: {
          task_id: z.string(),
          role_key: z.string(),
          summary: z.string().min(10),
          steps: z.array(z.string()).optional(),
          files_to_touch: z.array(z.string()).optional(),
          risks: z.array(z.string()).optional(),
        },
        annotations: WRITE_IDEM,
      }, (a) => run(() => tasks.submitPlan(a.task_id, a)));

      server.registerTool('approve_plan', {
        description: 'Plan Approval Gate: aprueba o solicita ajustes a un plan registrado.',
        inputSchema: {
          task_id: z.string(),
          decision: z.enum(['approve', 'request_changes']),
          reviewer_role: z.string(),
          notes: z.string().optional(),
        },
        annotations: WRITE_IDEM,
      }, (a) => run(() => tasks.approvePlan(a.task_id, a)));

      server.registerTool('link_git', {
        description: 'Vincula rama, worktree, PR/issue (http/https) o commit a una historia.',
        inputSchema: {
          task_id: z.string(),
          branch: z.string().optional(),
          worktree_path: z.string().optional(),
          pr_url: z.string().optional(),
          issue_url: z.string().optional(),
          issue_number: z.number().int().positive().optional(),
          commit_sha: z.string().optional(),
        },
        annotations: WRITE_IDEM,
      }, (a) => run(() => tasks.linkGit(a.task_id, a)));

      server.registerTool('submit_for_review', {
        description: 'Entrega historia a revisión con evidencia verificable, verify_git opcional y telemetría.',
        inputSchema: {
          task_id: z.string(),
          role_key: z.string(),
          files_changed: z.array(z.string()),
          tests_run: z.array(z.string().min(1)).min(1),
          summary: z.string().min(20),
          verify_git: z.boolean().optional(),
          usage: z.object({
            provider: z.string().optional(),
            model: z.string().min(1),
            input_tokens: z.number().int().min(0).default(0),
            output_tokens: z.number().int().min(0).default(0),
            estimated_cost_usd: z.number().min(0).default(0),
          }).optional(),
        },
        annotations: WRITE,
      }, (a) => run(() => tasks.submitForReview(a.task_id, a)));

      server.registerTool('review_task', {
        description: 'Dictamen independiente de QA (approve requiere verification y reviewer_role != autor).',
        inputSchema: {
          task_id: z.string(),
          decision: z.enum(['approve', 'request_changes']),
          checklist: z.array(z.string()).min(1),
          reviewer_role: z.string().default('qa_security_guard'),
          verification: z.object({
            commands_run: z.array(z.string().min(1)).min(1),
            notes: z.string().min(20),
          }).optional(),
        },
        annotations: WRITE,
      }, (a) => run(() => tasks.reviewTask(a.task_id, a)));
    }

    if (has('leases')) {
      server.registerTool('reserve_files', {
        description: 'Reserva archivos evitando colisiones (409) entre agentes en paralelo.',
        inputSchema: {
          task_id: z.string(),
          role_key: z.string(),
          files: z.array(z.string().min(1)).min(1),
          ttl_minutes: z.number().int().min(5).max(240).default(60),
          branch: z.string().optional(),
          worktree_path: z.string().optional(),
        },
        annotations: WRITE,
      }, (a) => run(() => tasks.reserveFiles(a.task_id, a)));

      server.registerTool('release_files', {
        description: 'Libera reservas de archivos de una historia.',
        inputSchema: { task_id: z.string(), files: z.array(z.string()).optional() },
        annotations: WRITE_IDEM,
      }, (a) => run(() => tasks.releaseFiles(a.task_id, a.files)));
    }

    if (has('meetings')) {
      server.registerTool('start_meeting', {
        description: 'Abre una reunión multi-agente.',
        inputSchema: {
          title: z.string().min(3).max(200),
          meeting_type: z.enum(['brainstorming', 'decision', 'compliance', 'daily', 'planning', 'retro']).default('daily'),
          participants: z.array(z.string()).min(1),
          project_id: z.string().optional(),
        },
        annotations: WRITE,
      }, (a) => run(() => extras.startMeeting(a)));

      server.registerTool('add_meeting_turn', {
        description: 'Registra intervención de un rol en una reunión abierta.',
        inputSchema: { meeting_id: z.string(), role_id: z.string(), statement: z.string().min(3) },
        annotations: WRITE,
      }, (a) => run(() => extras.addMeetingTurn(a.meeting_id, a)));

      server.registerTool('close_meeting', {
        description: 'Cierra la reunión con resolución y action_items opcionales.',
        inputSchema: {
          meeting_id: z.string(),
          summary: z.string().optional(),
          resolution: z.string().min(5),
          action_items: z.array(z.object({
            title: z.string().min(3),
            assigned_to: z.string().default('project_manager'),
            story_points: storyPoints.default(2),
            priority: z.enum(PRIORITIES).default('media'),
          })).optional(),
        },
        annotations: WRITE,
      }, (a) => run(() => extras.closeMeeting(a.meeting_id, a)));
    }

    if (has('decisions')) {
      server.registerTool('record_decision', {
        description: 'Registra una decisión de arquitectura (ADR).',
        inputSchema: {
          title: z.string().min(5),
          context: z.string().min(5),
          decision: z.string().min(5),
          consequences: z.string().optional(),
          status: z.enum(['proposed', 'accepted', 'rejected', 'deprecated']).default('accepted'),
          code: z.string().optional(),
          project_id: z.string().optional(),
        },
        annotations: WRITE,
      }, (a) => run(() => extras.recordDecision(a)));
    }

    if (has('sprint')) {
      server.registerTool('start_sprint', {
        description: 'Abre el siguiente sprint del proyecto y cierra el activo.',
        inputSchema: {
          name: z.string().min(3).max(200),
          goal: z.string().max(500).optional(),
          days_remaining: z.number().int().min(1).max(60).optional(),
          velocity_points: z.number().int().min(1).max(500).optional(),
          project_id: z.string().optional(),
        },
        annotations: WRITE,
      }, (a) => run(() => extras.startSprint(a)));

      server.registerTool('report_usage', {
        description: 'Registra consumo de tokens/costo de clientes externos en el sprint activo.',
        inputSchema: {
          model: z.string().min(1),
          provider: z.string().default('external'),
          role_key: z.string().default('mcp_agent'),
          task_id: z.string().optional(),
          input_tokens: z.number().int().min(0).default(0),
          output_tokens: z.number().int().min(0).default(0),
          estimated_cost_usd: z.number().min(0).default(0),
        },
        annotations: WRITE,
      }, (a) => run(() => ({ usage: tasks.reportUsage(a) })));
    }

    if (has('memory')) {
      server.registerTool('remember', {
        description: 'Guarda o actualiza un nodo de memoria nodular del proyecto.',
        inputSchema: {
          title: z.string().min(3).max(200),
          content: z.string().min(5),
          role_id: z.string().default('all'),
          node_type: z.enum(['progress', 'decision', 'learning', 'scratchpad', 'domain']).default('learning'),
          importance: z.number().int().min(1).max(10).default(5),
          project_id: z.string().optional(),
          id: z.string().optional(),
        },
        annotations: WRITE,
      }, (a) => run(() => extras.remember(a)));

      server.registerTool('forget', {
        description: 'Desactiva o elimina un nodo de memoria.',
        inputSchema: { memory_id: z.string(), hard_delete: z.boolean().default(false) },
        annotations: WRITE,
      }, (a) => run(() => extras.forget(a.memory_id, a.hard_delete)));
    }

    if (has('projects')) {
      server.registerTool('list_projects', {
        description: 'Lista proyectos del tablero e indica el activo.',
        inputSchema: {},
        annotations: READ_ONLY,
      }, () => run(() => tasks.listProjects()));

      server.registerTool('switch_project', {
        description: 'Cambia el proyecto activo del tablero.',
        inputSchema: { project_id: z.string().min(1) },
        annotations: WRITE_IDEM,
      }, (a) => run(() => tasks.switchProject(a.project_id)));
    }

    if (director && (process.env.AGILEFORGE_ENGINE_TOOLS || '').toLowerCase() === 'on') {
      server.registerTool('director_instruction', {
        description: 'Envía una instrucción al Director General usando el Hub Multi-LLM.',
        inputSchema: { instruction: z.string().min(3) },
        annotations: WRITE,
      }, (a) => run(() => director.runInstruction(a.instruction)));

      server.registerTool('ask_agent', {
        description: 'Consulta a cualquier rol mediante el Hub Multi-LLM.',
        inputSchema: { role_id: z.string(), message: z.string().min(2) },
        annotations: WRITE,
      }, (a) => run(() => director.askAgent(a.role_id, a.message)));
    }
  }

  // ── 5 Native MCP Prompts ──────────────────────────────────────────
  const prompt = (text: string) => ({ messages: [{ role: 'user' as const, content: { type: 'text' as const, text } }] });
  server.registerPrompt('pick-next-task', {
    title: 'Tomar Siguiente Historia',
    description: 'Obtiene la siguiente historia desbloqueada, consulta estándares del rol y reserva archivos.',
    argsSchema: { role_key: z.string() },
  }, ({ role_key }) => prompt(`Actúa como ${role_key}: 1) get_next_task(role="${role_key}"), 2) get_task + get_role_brief, 3) claim_task + reserve_files, 4) submit_for_review al terminar.`));

  server.registerPrompt('qa-review', {
    title: 'Revisión Independiente QA',
    description: 'Audita una historia en revisión aplicando sec-iso27001-owasp-ssdf y qa-iso29119-istqb.',
    argsSchema: { task_id: z.string() },
  }, ({ task_id }) => prompt(`Audita ${task_id} con get_task y get_standard("sec-iso27001-owasp-ssdf") verificando evidencia y pruebas reales; luego dictamina con review_task.`));

  server.registerPrompt('handoff', {
    title: 'Traspaso Estructurado (Handoff)',
    description: 'Empaqueta avances, pendientes, archivos tocados y riesgos en handoff_task.',
    argsSchema: { task_id: z.string(), from_role: z.string(), to_role: z.string().optional() },
  }, ({ task_id, from_role, to_role }) => prompt(`Registra handoff_task para ${task_id} desde ${from_role}${to_role ? ` hacia ${to_role}` : ''}.`));

  server.registerPrompt('plan-sprint', {
    title: 'Planificar Sprint',
    description: 'Revisa panorama, sprint, decisiones y memorias antes de priorizar.',
    argsSchema: { project: z.string().optional() },
  }, ({ project }) => prompt(`Revisa get_overview${project ? `(project="${project}")` : ''}, get_sprint_status, list_decisions y list_memories.`));

  server.registerPrompt('triage-bug', {
    title: 'Triaje de Bug',
    description: 'Busca antecedentes con search_board antes de diagnosticar y registrar un bug.',
    argsSchema: { symptom: z.string() },
  }, ({ symptom }) => prompt(`Ejecuta search_board("${symptom}") para revisar historias, memorias y ADRs previos antes de crear una historia.`));

  // ── 9 URI Resources + MCP App UI ──────────────────────────────────
  const jsonRes = (uri: URL, data: unknown) => ({ contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(data) }] });
  server.resource('overview', 'agileforge://overview', async (uri) => jsonRes(uri, tasks.getOverview()));
  server.resource('sprint-current', 'agileforge://sprint/current', async (uri) => jsonRes(uri, extras.getSprintStatus()));
  server.resource('decisions-recent', 'agileforge://decisions', async (uri) => jsonRes(uri, extras.listDecisions()));
  server.resource('memories-active', 'agileforge://memories', async (uri) => jsonRes(uri, extras.listMemories()));
  server.resource('meetings-recent', 'agileforge://meetings/recent', async (uri) => jsonRes(uri, extras.listMeetings()));
  server.resource('leases', 'agileforge://leases', async (uri) => jsonRes(uri, tasks.listFileLeases()));
  server.resource('standards-list', 'agileforge://standards', async (uri) => jsonRes(uri, { standards: standards.list() }));
  server.resource('standard-detail', new ResourceTemplate('agileforge://standards/{id}', { list: undefined }), async (uri, v) =>
    jsonRes(uri, standards.get(String(v.id)) || { error: 'Not found' })
  );
  server.resource('task-detail', new ResourceTemplate('agileforge://task/{id}', { list: undefined }), async (uri, v) =>
    jsonRes(uri, tasks.getTask(String(v.id)))
  );
  server.resource('board-ui', 'ui://agileforge/board', { mimeType: 'text/html;profile=mcp-app' }, async (uri) => {
    const ov = tasks.getOverview();
    const html = `<!doctype html><html lang="es"><meta charset="utf-8"><title>${ov.project.name} v4</title><body style="font-family:system-ui;background:#0f172a;color:#e2e8f0;padding:16px"><h2>${ov.project.name} · v4.0</h2><p>${ov.tasks.length} historias · ${ov.leases.length} reservas activas</p><pre>${JSON.stringify(ov.tasks, null, 2)}</pre></body></html>`;
    return { contents: [{ uri: uri.href, mimeType: 'text/html;profile=mcp-app', text: html }] };
  });

  return server;
}
