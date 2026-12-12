import { ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { toolsetEnabled } from '../config.js';
import { READ_ONLY, ok, run } from './util.js';
import { BOARD_VIEW_URI, CARD_VIEW_URI, MEETING_VIEW_URI } from '../ui-app.js';
export const PRIORITIES = ['critica', 'alta', 'media', 'baja'];
export const STATUSES = ['backlog', 'en_progreso', 'revision', 'completada'];
export const SEARCH_SCOPES = ['all', 'tasks', 'memories', 'decisions', 'meetings'];
export function registerReadTools(server, c) {
    const cfg = c.cfg;
    const has = (g) => toolsetEnabled(cfg, g);
    if (has('sprint') || has('tasks')) {
        server.registerTool('get_overview', {
            description: 'Panorama completo del proyecto en una llamada: sprint, columnas, tareas, quién trabaja en qué, reuniones, decisiones y actividad reciente.',
            inputSchema: { project: z.string().max(20000).optional().describe('Id de proyecto (por defecto, el activo)') },
            annotations: READ_ONLY,
            _meta: { ui: { resourceUri: BOARD_VIEW_URI } },
        }, (a) => run(() => c.get('overview', { project: a.project }), ['success']));
    }
    if (has('sprint')) {
        server.registerTool('get_sprint_status', {
            description: 'Estado del sprint: objetivo, días restantes, velocidad y puntos por columna.',
            inputSchema: {},
            annotations: READ_ONLY,
        }, () => run(() => c.get('sprint/status')));
    }
    if (has('tasks')) {
        server.registerTool('get_task_trace', {
            description: 'Traza del agente en una historia: resumen (spans, errores, herramientas, tokens, coste) y export OTLP JSON para Jaeger/Langfuse/Phoenix.',
            inputSchema: {
                task_id: z.string().max(200),
                summary_only: z.boolean().default(true).describe('false = incluir los spans OTLP completos (más tokens)'),
            },
            annotations: READ_ONLY,
        }, async (a) => run(async () => {
            const r = await c.get(`tasks/${encodeURIComponent(a.task_id)}/trace`);
            return a.summary_only ? { success: r?.success, task_id: r?.task_id, summary: r?.summary } : r;
        }, ['success']));
        server.registerTool('get_review_queue', {
            description: 'Cola de revisión de QA: historias en Review ordenadas por antigüedad, con su estado de DoD, evidencia y PR.',
            inputSchema: { project: z.string().max(200).optional() },
            annotations: READ_ONLY,
        }, (a) => run(() => c.get('review-queue', { project: a.project }), ['success']));
        server.registerTool('list_tasks', {
            description: 'Lista historias del tablero (forma compacta por defecto). Filtros opcionales.',
            inputSchema: {
                status: z.enum(STATUSES).optional().describe('Columna'),
                role: z.string().max(20000).optional().describe('Rol asignado, ej. backend_architect'),
                priority: z.enum(PRIORITIES).optional(),
                project: z.string().max(20000).optional(),
                compact: z.boolean().default(true).describe('false = datos completos (más tokens)'),
            },
            annotations: READ_ONLY,
        }, (a) => run(() => c.get('tasks', { status: a.status, role: a.role, priority: a.priority, project: a.project, compact: a.compact === false ? undefined : 1 }), ['success']));
        server.registerTool('get_task', {
            description: 'Detalle de una historia: criterios, DoD, dependencias, handoff, comentarios y eventos.',
            inputSchema: { task_id: z.string().max(20000).describe('Ej. US-101') },
            annotations: READ_ONLY,
            // Hosts con MCP Apps pintan la ficha con la vista ui://agileforge/card; el resto recibe el JSON de siempre.
            _meta: { ui: { resourceUri: CARD_VIEW_URI } },
        }, (a) => run(() => c.get(`tasks/${encodeURIComponent(a.task_id)}`)));
        server.registerTool('get_next_task', {
            description: 'Devuelve la siguiente historia en backlog sin dependencias bloqueantes (ordenada por prioridad y antigüedad) y el conteo de bloqueadas.',
            inputSchema: {
                role: z.string().max(20000).optional().describe('Filtrar por rol asignado, ej. backend_architect'),
                project: z.string().max(20000).optional().describe('ID de proyecto (por defecto el activo)'),
            },
            annotations: READ_ONLY,
        }, (a) => run(() => c.get('tasks/next', { role: a.role, project: a.project }), ['success']));
        server.registerTool('get_activity', {
            description: 'Actividad reciente del equipo (eventos del tablero), más nueva primero.',
            inputSchema: { limit: z.number().int().min(1).max(100).default(30) },
            annotations: READ_ONLY,
        }, (a) => run(() => c.get('events', { limit: a.limit }), ['success']));
    }
    if (has('meetings')) {
        server.registerTool('list_meetings', {
            description: 'Lista reuniones recientes (compacto: sin turnos completos).',
            inputSchema: {
                project: z.string().max(20000).optional().describe('ID de proyecto (por defecto todos)'),
                limit: z.number().int().min(1).max(50).default(5),
                compact: z.boolean().default(true).describe('false = incluye turnos completos'),
            },
            annotations: READ_ONLY,
        }, (a) => run(() => c.get('meetings', { project: a.project, limit: a.limit, compact: a.compact === false ? undefined : 1 }), ['success']));
        server.registerTool('get_meeting', {
            description: 'Acta completa de una reunión con todos sus turnos.',
            inputSchema: { meeting_id: z.string().max(20000).describe('Ej. MEET-001') },
            annotations: READ_ONLY,
            _meta: { ui: { resourceUri: MEETING_VIEW_URI } },
        }, (a) => run(() => c.get(`meetings/${encodeURIComponent(a.meeting_id)}`)));
    }
    if (has('decisions')) {
        server.registerTool('list_decisions', {
            description: 'Decisiones de arquitectura (ADR) más recientes.',
            inputSchema: {
                project: z.string().max(20000).optional().describe('ID de proyecto (por defecto todos)'),
                limit: z.number().int().min(1).max(100).default(10),
            },
            annotations: READ_ONLY,
        }, (a) => run(() => c.get('decisions', { project: a.project, limit: a.limit }), ['success']));
    }
    if (has('roles')) {
        server.registerTool('get_role_brief', {
            description: 'Prompt oficial de un rol, su especialidad y skills activas.',
            inputSchema: { role_id: z.string().max(20000).describe('Ej. project_manager, backend_architect') },
            annotations: READ_ONLY,
        }, (a) => run(() => c.get(`roles/${encodeURIComponent(a.role_id)}/brief`)));
        server.registerTool('export_agents', {
            description: 'Exporta el equipo como AGENTS.md, Agent Skills (.agents/skills/*/SKILL.md) y una Agent Card A2A de descubrimiento (.agents/agileforge-team.json). Devuelve los archivos (rutas relativas a la raíz del repo) y en skipped los roles omitidos por nombre inválido o colisión. Para escribirlos en disco con rutas confinadas usa `npm run export-agents` en el repositorio.',
            inputSchema: {
                project: z.string().max(200).optional(),
                paths_only: z.boolean().default(false).describe('true = solo las rutas, sin contenido'),
            },
            annotations: READ_ONLY,
        }, async (a) => run(async () => {
            const r = await c.get('export/agents', { project: a.project });
            return a.paths_only ? { ...r, files: (r?.files ?? []).map((f) => f.path) } : r;
        }, ['success']));
    }
    if (has('memory')) {
        server.registerTool('list_memories', {
            description: 'Lista nodos de la memoria interna de agentes del proyecto (avances, decisiones, aprendizajes, notas).',
            inputSchema: {
                project: z.string().max(20000).optional().describe('ID de proyecto (por defecto el activo)'),
                role: z.string().max(20000).optional().describe('Rol asignado o "all"'),
                node_type: z.enum(['progress', 'decision', 'learning', 'scratchpad', 'domain']).optional().describe('Tipo de nodo de memoria'),
                limit: z.number().int().min(1).max(100).default(30),
                active_only: z.boolean().default(true).describe('Solo memorias activas'),
            },
            annotations: READ_ONLY,
        }, (a) => run(() => c.get('memories', { project: a.project, role: a.role, type: a.node_type, limit: a.limit, active_only: a.active_only ? 1 : undefined }), ['success']));
        server.registerTool('get_memory', {
            description: 'Obtiene el detalle completo de un nodo de memoria por su ID.',
            inputSchema: { memory_id: z.string().max(20000).describe('ID del nodo de memoria, ej. MEM-A1B2C3D4') },
            annotations: READ_ONLY,
        }, (a) => run(() => c.get(`memories/${encodeURIComponent(a.memory_id)}`)));
    }
    if (has('search')) {
        server.registerTool('search_board', {
            description: 'Búsqueda rápida transversal en historias, memorias, decisiones (ADR) y reuniones del proyecto sin volcar listas completas al contexto.',
            inputSchema: {
                query: z.string().max(20000).min(2).describe('Texto a buscar (mínimo 2 caracteres)'),
                scope: z.enum(SEARCH_SCOPES).default('all').describe('Ámbito: all, tasks, memories, decisions o meetings'),
                project: z.string().max(20000).optional().describe('ID de proyecto (por defecto el activo)'),
                limit: z.number().int().min(1).max(50).default(15),
            },
            annotations: READ_ONLY,
        }, (a) => run(() => c.get('search', { q: a.query, scope: a.scope, project: a.project, limit: a.limit }), ['success']));
    }
    if (has('leases')) {
        server.registerTool('list_file_leases', {
            description: 'Lista las reservas activas de archivos (file leases) para evitar colisiones entre agentes trabajando en paralelo.',
            inputSchema: {
                project: z.string().max(20000).optional().describe('ID de proyecto (por defecto el activo)'),
                task_id: z.string().max(20000).optional().describe('Filtrar por historia específica'),
            },
            annotations: READ_ONLY,
        }, (a) => run(() => c.get('leases', { project: a.project, task_id: a.task_id }), ['success']));
    }
    if (has('standards')) {
        server.registerTool('list_standards', {
            description: 'Lista el catálogo de normas ISO, marcos de gobierno (COBIT, ITIL, OWASP, SRE, WCAG, JTBD, etc.) y buenas prácticas aplicables bajo demanda. Filtra por rol o palabra clave.',
            inputSchema: {
                role: z.string().max(20000).optional().describe('Filtrar por rol, ej. qa_security_guard, director, devops_release'),
                query: z.string().max(20000).optional().describe('Palabra clave, ej. iso27001, itil, cobit, wcag, marketing'),
            },
            annotations: READ_ONLY,
        }, (a) => run(() => c.get('standards', { role: a.role, q: a.query }), ['success']));
        server.registerTool('get_standard', {
            description: 'Obtiene los controles clave, antipatrones y checklist accionable de un estándar por su ID (ej. sec-iso27001-owasp-ssdf). Úsalo solo cuando la historia lo amerite.',
            inputSchema: {
                standard_id: z.string().max(20000).min(2).describe('ID del estándar tal como lo devuelve list_standards o get_role_brief'),
            },
            annotations: READ_ONLY,
        }, (a) => run(() => c.get(`standards/${encodeURIComponent(a.standard_id)}`), ['success']));
    }
    server.registerTool('connection_info', {
        description: 'Diagnóstico de conexión: URL usada, modo, toolsets activos, origen de la configuración y si la API responde. Nunca muestra el token.',
        inputSchema: {},
        annotations: READ_ONLY,
    }, async () => {
        const info = {
            api_url: cfg.apiUrl,
            url_origen: cfg.urlOrigin,
            modo: cfg.mode === 'vista' ? 'vista (solo lectura)' : 'control',
            toolsets: cfg.toolsetsRaw,
            token: cfg.token ? `configurado (${cfg.tokenKind}; origen: ${cfg.tokenOrigin})` : 'NO configurado',
            herramientas_motor: cfg.engineTools,
        };
        if (cfg.configWarning)
            info.aviso_config = cfg.configWarning;
        try {
            await c.get('sprint/status');
            info.api = 'responde';
        }
        catch (e) {
            info.api = `error: ${e.message}`;
            info.como_arreglar = cfg.token
                ? 'El panel rechazó el token o no responde en esa URL: comprueba que api_url apunte a tu panel (XAMPP: http://localhost/<carpeta>/api; php -S: http://127.0.0.1:8080/api) y que el token sea el AGILEFORGE_API_TOKEN del .env del panel. Reinicia Claude Code tras cambiarlo.'
                : 'En la carpeta del panel ejecuta una vez: npm run connect. Escribe ~/.agileforge/config.json con la URL que responde y el token del .env del panel. Luego reinicia Claude Code y usa /agileforge:start.';
        }
        return ok(info);
    });
}
/**
 * Recursos MCP de solo lectura (agileforge://...).
 * `roles` (agileforge://roles → GET /roles) solo con el token completo: el token de vista tiene una lista blanca de rutas GET
 * (overview, events, meetings, decisions, tasks, memories, search, leases, sprint/status, roles/{id}/brief) y recibiría 403.
 */
export function registerReadResources(server, c, opts = { roles: false }) {
    const json = (uri, data) => ({ contents: [{ uri: uri.href, text: JSON.stringify(data), mimeType: 'application/json' }] });
    server.resource('sprint-current', 'agileforge://sprint/current', async (uri) => json(uri, await c.get('sprint/status')));
    if (opts.roles)
        server.resource('roles-list', 'agileforge://roles', async (uri) => json(uri, await c.get('roles')));
    server.resource('decisions-recent', 'agileforge://decisions', async (uri) => json(uri, await c.get('decisions', { limit: 20 })));
    server.resource('memories-active', 'agileforge://memories', async (uri) => json(uri, await c.get('memories', { active_only: 1, limit: 30 })));
    server.resource('meetings-recent', 'agileforge://meetings/recent', async (uri) => json(uri, await c.get('meetings', { compact: 1, limit: 10 })));
    server.resource('file-leases', 'agileforge://leases', async (uri) => json(uri, await c.get('leases')));
    server.resource('standards-catalog', 'agileforge://standards', async (uri) => json(uri, await c.get('standards')));
    server.resource('standard-detail', new ResourceTemplate('agileforge://standards/{id}', {
        list: async () => {
            const res = await c.get('standards');
            const list = Array.isArray(res?.standards) ? res.standards : [];
            return {
                resources: list.map((s) => ({
                    uri: `agileforge://standards/${encodeURIComponent(String(s.id))}`,
                    name: `${s.id}: ${s.title}`,
                    mimeType: 'application/json',
                })),
            };
        },
    }), async (uri, v) => json(uri, await c.get(`standards/${encodeURIComponent(String(v.id))}`)));
    server.resource('task-detail', new ResourceTemplate('agileforge://task/{id}', {
        list: async () => {
            const res = await c.get('tasks', { compact: 1 });
            const tasks = Array.isArray(res?.tasks) ? res.tasks : [];
            return {
                resources: tasks.slice(0, 50).map((t) => ({
                    uri: `agileforge://task/${encodeURIComponent(String(t.id))}`,
                    name: `${t.id}: ${t.title}`,
                    mimeType: 'application/json',
                })),
            };
        },
    }), async (uri, v) => json(uri, await c.get(`tasks/${encodeURIComponent(String(v.id))}`)));
}
