import { z } from 'zod';
import { toolsetEnabled } from '../config.js';
import { PRIORITIES } from './read.js';
import { READ_ONLY, WRITE, WRITE_DESTRUCTIVE, WRITE_IDEMPOTENT, run } from './util.js';
const enc = encodeURIComponent;
/** Story points Fibonacci (el servidor acepta solo 1, 2, 3, 5, 8 y 13). */
const FIB = [1, 2, 3, 5, 8, 13];
const storyPoints = z
    .number()
    .int()
    .refine((n) => FIB.includes(n), { message: 'Usa un valor Fibonacci: 1, 2, 3, 5, 8 o 13' });
export function registerWriteTools(server, c) {
    const dflt = c.cfg.client;
    const has = (g) => toolsetEnabled(c.cfg, g);
    const post = (route, body) => run(() => c.post(route, body), ['success']);
    if (has('tasks')) {
        server.registerTool('create_task', {
            description: 'Crea una historia en el backlog (queda pendiente de aprobación humana). Permite declarar dependencias bloqueantes (depends_on).',
            inputSchema: {
                title: z.string().min(5).max(200).describe('Título de la historia (máximo 200 caracteres)'),
                assigned_to: z.string().describe('Rol ejecutor, ej. backend_architect'),
                user_story: z.string().describe('"Como [rol], quiero [acción], para [beneficio]"'),
                dod: z.string().describe('Definition of Done verificable'),
                story_points: storyPoints.default(2).describe('Fibonacci: 1, 2, 3, 5, 8 o 13'),
                priority: z.enum(PRIORITIES).default('media'),
                description: z.string().optional(),
                skills: z.array(z.string()).optional().describe('Skills sugeridas'),
                depends_on: z.array(z.string().min(1)).optional().describe('IDs de historias que deben estar completadas antes de poder tomar esta, ej. ["US-001"]'),
            },
            annotations: WRITE,
        }, (a) => post('tasks', { ...a, client: dflt }));
        server.registerTool('claim_task', {
            description: 'Toma una historia del proyecto activo: la asigna a un rol existente, la pasa a en_progreso y la bloquea (lock). Falla con 409 si tiene dependencias sin completar o espera firma humana.',
            inputSchema: {
                task_id: z.string(),
                role_key: z.string().describe('Rol que la toma (debe existir)'),
                client: z.string().optional().describe('Cliente, ej. claude-code'),
            },
            annotations: WRITE,
        }, (a) => post(`tasks/${enc(a.task_id)}/claim`, { role_key: a.role_key, client: a.client || dflt }));
        server.registerTool('heartbeat_task', {
            description: 'Renueva el lock de una historia en_progreso (TTL 30 min) y extiende sus reservas de archivos activas durante ejecuciones largas.',
            inputSchema: {
                task_id: z.string(),
                role_key: z.string().describe('Rol dueño del lock'),
                client: z.string().optional(),
            },
            annotations: WRITE_IDEMPOTENT,
        }, (a) => post(`tasks/${enc(a.task_id)}/heartbeat`, { role_key: a.role_key, client: a.client || dflt }));
        server.registerTool('submit_plan', {
            description: 'Plan Approval Gate: registra un plan técnico breve (pasos, archivos a tocar y riesgos) antes de escribir código, para revisión rápida y menor fatiga de supervisión.',
            inputSchema: {
                task_id: z.string(),
                role_key: z.string().describe('Rol que propone el plan'),
                summary: z.string().min(10).describe('Resumen conciso del enfoque técnico'),
                steps: z.array(z.string().min(1)).optional().describe('Pasos ordenados de implementación'),
                files_to_touch: z.array(z.string().min(1)).optional().describe('Rutas de archivos previstos'),
                risks: z.array(z.string().min(1)).optional().describe('Riesgos o supuestos a validar'),
                client: z.string().optional(),
            },
            annotations: WRITE_IDEMPOTENT,
        }, (a) => post(`tasks/${enc(a.task_id)}/plan`, { ...a, client: a.client || dflt }));
        server.registerTool('approve_plan', {
            description: 'Plan Approval Gate: aprueba o solicita ajustes a un plan registrado en una historia.',
            inputSchema: {
                task_id: z.string(),
                decision: z.enum(['approve', 'request_changes']),
                reviewer_role: z.string().describe('Rol revisor (ej. director, lead_architect, qa_security_guard)'),
                notes: z.string().optional().describe('Observaciones o condiciones'),
                client: z.string().optional(),
            },
            annotations: WRITE_IDEMPOTENT,
        }, (a) => post(`tasks/${enc(a.task_id)}/plan/approve`, { ...a, client: a.client || dflt }));
        server.registerTool('link_git', {
            description: 'Vincula metadatos Git/GitHub (rama, worktree, PR, issue o commit) a una historia del tablero.',
            inputSchema: {
                task_id: z.string(),
                branch: z.string().optional().describe('Nombre de la rama git'),
                worktree_path: z.string().optional().describe('Ruta del git worktree'),
                pr_url: z.string().optional().describe('URL del Pull Request en GitHub/GitLab'),
                issue_url: z.string().optional().describe('URL del Issue en GitHub/GitLab'),
                issue_number: z.number().int().positive().optional().describe('Número del issue'),
                commit_sha: z.string().optional().describe('Hash del commit'),
                role_key: z.string().optional(),
                client: z.string().optional(),
            },
            annotations: WRITE_IDEMPOTENT,
        }, (a) => post(`tasks/${enc(a.task_id)}/git`, { ...a, client: a.client || dflt }));
        server.registerTool('import_prd', {
            description: 'Importa un lote de historias (1 a 30) derivadas de un PRD o issues, resolviendo dependencias relativas (#0, #1...) o por ID real en una sola llamada.',
            inputSchema: {
                tasks: z.array(z.object({
                    title: z.string().min(5).max(200),
                    assigned_to: z.string().describe('Rol ejecutor'),
                    user_story: z.string().optional(),
                    dod: z.string().optional(),
                    story_points: storyPoints.default(2),
                    priority: z.enum(PRIORITIES).default('media'),
                    description: z.string().optional(),
                    depends_on: z.array(z.string().min(1)).optional().describe('IDs existentes o índices relativos "#0", "#1"'),
                })).min(1).max(30),
                created_by: z.string().optional(),
            },
            annotations: WRITE,
        }, (a) => post('tasks/batch', { ...a, client: dflt }));
        server.registerTool('handoff_task', {
            description: 'Registra un contrato estructurado de traspaso (handoff) entre roles o sesiones, libera el lock y libera las reservas de archivos de la historia.',
            inputSchema: {
                task_id: z.string(),
                from_role: z.string().describe('Rol que entrega el trabajo'),
                to_role: z.string().optional().describe('Rol destino opcional (reasigna la historia si se indica)'),
                completed: z.string().min(5).describe('Qué quedó terminado y verificado'),
                remaining: z.string().min(5).describe('Qué falta exactamente por completar'),
                files_touched: z.array(z.string()).optional().describe('Rutas de archivos modificados'),
                contracts_changed: z.array(z.string()).optional().describe('Contratos, esquemas o endpoints cambiados'),
                commands_verified: z.array(z.string()).optional().describe('Comandos/pruebas ya ejecutados'),
                open_risks: z.array(z.string()).optional().describe('Riesgos, bloqueos o decisiones pendientes'),
                client: z.string().optional(),
            },
            annotations: WRITE,
        }, (a) => post(`tasks/${enc(a.task_id)}/handoff`, { ...a, client: a.client || dflt }));
        server.registerTool('update_task_status', {
            description: 'Mueve una historia del proyecto activo a backlog o en_progreso con una nota. Para mover a revisión usa submit_for_review. Historias aprobadas por QA o con lock vigente de otro rol no se pueden mover por clientes externos; completar exige client=web.',
            inputSchema: {
                task_id: z.string(),
                // 'revision' solo se alcanza con submit_for_review: el API lo rechaza aquí para clientes externos (AUD-M)
                status: z.enum(['backlog', 'en_progreso']),
                note: z.string().min(5).describe('Motivo del cambio'),
                role_key: z.string().optional().describe('Rol que cambia el estado'),
                client: z.string().optional(),
            },
            annotations: WRITE,
        }, (a) => post(`tasks/${enc(a.task_id)}/status`, { status: a.status, note: a.note, role: a.role_key, client: a.client || dflt }));
        server.registerTool('add_comment', {
            description: 'Añade un comentario o reporte de avance a una historia del proyecto activo (máximo 5000 caracteres, rol existente).',
            inputSchema: {
                task_id: z.string(),
                role: z.string().describe('Rol autor (debe existir)'),
                content: z.string().min(1).max(5000).describe('Contenido del comentario (máximo 5000 caracteres)'),
                name: z.string().optional(),
                avatar: z.string().optional(),
            },
            annotations: WRITE,
        }, (a) => post(`tasks/${enc(a.task_id)}/comments`, { role: a.role, content: a.content, name: a.name || a.role, avatar: a.avatar || '💬' }));
        server.registerTool('submit_for_review', {
            description: 'Entrega una historia del proyecto activo a revisión con evidencia verificable (archivos, pruebas ejecutadas y resumen de al menos 20 caracteres). Libera automáticamente las reservas de archivos. Acepta verify_git y telemetría usage opcional.',
            inputSchema: {
                task_id: z.string(),
                role_key: z.string().describe('Rol que entrega'),
                files_changed: z.array(z.string()),
                tests_run: z.array(z.string()).min(1).describe('Pruebas ejecutadas y su resultado (mínimo 1), ej. "npm test: 24 ok"'),
                summary: z.string().min(20).describe('Resumen detallado de la entrega (mínimo 20 caracteres)'),
                verify_git: z.boolean().optional().describe('true = comprueba que los archivos declarados existen en el workspace del proyecto'),
                usage: z.object({
                    provider: z.string().optional(),
                    model: z.string().min(1),
                    input_tokens: z.number().int().min(0).default(0),
                    output_tokens: z.number().int().min(0).default(0),
                    estimated_cost_usd: z.number().min(0).default(0),
                }).optional().describe('Telemetría opcional de tokens/costo consumidos en la entrega'),
            },
            annotations: WRITE,
        }, (a) => post(`tasks/${enc(a.task_id)}/submit-review`, {
            role_key: a.role_key,
            evidence: {
                files_changed: a.files_changed,
                tests_run: a.tests_run,
                summary: a.summary,
                ...(a.verify_git ? { verify_git: true } : {}),
                ...(a.usage ? { usage: a.usage } : {}),
            },
        }));
        server.registerTool('review_task', {
            description: 'Dictamina una historia en revisión. approve exige que el revisor sea QA (qa_security_guard), distinto de quien la tomó, evidencia previa, tiempo mínimo transcurrido y verification (commands_run como cadenas y notes). Con firma humana activa la historia permanece en revisión hasta la firma en el panel web. No se puede aprobar dos veces.',
            inputSchema: {
                task_id: z.string(),
                decision: z.enum(['approve', 'request_changes']),
                checklist: z.array(z.string()).describe('Criterios DoD verificados'),
                reviewer_role: z.string().describe('Normalmente qa_security_guard'),
                verification: z.object({
                    commands_run: z.array(z.string()).min(1).describe('Comandos ejecutados para verificar'),
                    notes: z.string().min(30).describe('Notas de verificación (mínimo 30 caracteres)'),
                }).optional().describe('Bloque de verificación técnica (obligatorio si decision=approve)'),
            },
            annotations: WRITE,
        }, (a) => post(`tasks/${enc(a.task_id)}/review`, {
            decision: a.decision,
            checklist: a.checklist,
            reviewer_role: a.reviewer_role,
            verification: a.verification,
        }));
    }
    if (has('leases')) {
        server.registerTool('reserve_files', {
            description: 'Reserva rutas de archivo para una historia evitando colisiones con otros agentes en paralelo (409 si otra historia tiene un lease activo). Opcionalmente registra rama y worktree git.',
            inputSchema: {
                task_id: z.string(),
                role_key: z.string().describe('Rol que reserva los archivos'),
                files: z.array(z.string().min(1)).min(1).describe('Rutas relativas de archivos a reservar'),
                ttl_minutes: z.number().int().min(5).max(240).default(60).describe('Duración de la reserva en minutos (5..240)'),
                branch: z.string().optional().describe('Rama git asociada'),
                worktree_path: z.string().optional().describe('Ruta del git worktree asociado'),
                client: z.string().optional(),
            },
            annotations: WRITE,
        }, (a) => post(`tasks/${enc(a.task_id)}/leases`, {
            role_key: a.role_key,
            files: a.files,
            ttl_minutes: a.ttl_minutes,
            branch: a.branch,
            worktree_path: a.worktree_path,
            client: a.client || dflt,
        }));
        server.registerTool('release_files', {
            description: 'Libera las reservas de archivos (file leases) de una historia (todas o las rutas indicadas).',
            inputSchema: {
                task_id: z.string(),
                files: z.array(z.string().min(1)).optional().describe('Rutas específicas a liberar (si se omite, libera todas las de la historia)'),
            },
            annotations: WRITE,
        }, (a) => post(`tasks/${enc(a.task_id)}/leases/release`, { files: a.files }));
    }
    if (has('meetings')) {
        server.registerTool('start_meeting', {
            description: 'Abre una sala de reunión entre roles existentes (brainstorming, decision, compliance o daily).',
            inputSchema: {
                meeting_type: z.enum(['brainstorming', 'decision', 'compliance', 'daily']),
                topic: z.string().min(5),
                participants: z.array(z.string()).min(2).describe('Roles participantes (deben existir)'),
                title: z.string().optional(),
            },
            annotations: WRITE,
        }, (a) => post('meetings', a));
        server.registerTool('add_meeting_turn', {
            description: 'Registra la intervención de un rol existente en una reunión abierta.',
            inputSchema: {
                meeting_id: z.string(),
                role_id: z.string().describe('Rol que interviene (debe existir)'),
                statement: z.string().min(10),
                name: z.string().optional(),
                alias: z.string().optional(),
                avatar: z.string().optional(),
                ai_model: z.string().optional(),
            },
            annotations: WRITE,
        }, (a) => { const { meeting_id, ...turn } = a; return post(`meetings/${enc(meeting_id)}/turns`, turn); });
        server.registerTool('close_meeting', {
            description: 'Cierra la reunión con resumen, resolución y, opcionalmente, historias derivadas asignadas a roles existentes.',
            inputSchema: {
                meeting_id: z.string(),
                summary: z.string().min(15),
                resolution: z.string().min(10),
                action_items: z.array(z.object({
                    title: z.string(),
                    assigned_to: z.string().describe('Rol asignado (debe existir)'),
                    story_points: storyPoints.default(2),
                    priority: z.enum(PRIORITIES).default('media'),
                    user_story: z.string().optional(),
                    dod: z.string().optional(),
                })).optional(),
            },
            annotations: WRITE,
        }, (a) => { const { meeting_id, ...data } = a; return post(`meetings/${enc(meeting_id)}/close`, data); });
    }
    if (has('decisions')) {
        server.registerTool('record_decision', {
            description: 'Registra una decisión de arquitectura (ADR).',
            inputSchema: {
                title: z.string().min(5),
                context: z.string().min(10),
                decision: z.string().min(10),
                consequences: z.string().min(10),
                status: z.enum(['proposed', 'accepted', 'rejected', 'deprecated']).default('accepted'),
                project_id: z.string().optional().describe('ID del proyecto (por defecto el activo)'),
            },
            annotations: WRITE,
        }, (a) => post('decisions', a));
    }
    if (has('sprint')) {
        server.registerTool('start_sprint', {
            description: 'Abre un sprint nuevo (número = último + 1) y cierra el activo del proyecto. Úsalo al planificar el siguiente sprint.',
            inputSchema: {
                name: z.string().min(3).max(200).describe('Nombre del sprint, p. ej. "Sprint 3: Pagos"'),
                goal: z.string().max(500).optional(),
                days_remaining: z.number().int().min(1).max(60).optional(),
                velocity_points: z.number().int().min(1).max(500).optional(),
                project_id: z.string().optional().describe('Proyecto; por defecto el activo'),
            },
            annotations: WRITE_DESTRUCTIVE,
        }, (a) => post('sprint/start', a));
        server.registerTool('report_usage', {
            description: 'Registra consumo de tokens y costo estimado de un cliente MCP externo en las métricas del sprint activo.',
            inputSchema: {
                model: z.string().min(1).describe('Modelo usado, ej. claude-sonnet-4-6 o gemini-2.5-pro'),
                provider: z.string().default('external').describe('Proveedor, ej. anthropic, google, openai'),
                role_key: z.string().default('mcp_agent').describe('Rol ejecutor'),
                task_id: z.string().optional().describe('Historia asociada, ej. US-101'),
                input_tokens: z.number().int().min(0).default(0),
                output_tokens: z.number().int().min(0).default(0),
                estimated_cost_usd: z.number().min(0).default(0),
            },
            annotations: WRITE,
        }, (a) => post('usage', a));
    }
    if (has('memory')) {
        server.registerTool('remember', {
            description: 'Guarda o actualiza un nodo de memoria interna del proyecto para un rol específico o para todo el equipo.',
            inputSchema: {
                title: z.string().min(3).max(200).describe('Título o concepto clave'),
                content: z.string().min(5).describe('Detalle de la memoria, lección aprendida, avance o nota de dominio'),
                role_id: z.string().default('all').describe('Rol asociado (ej. backend_architect, lead_architect) o "all"'),
                node_type: z.enum(['progress', 'decision', 'learning', 'scratchpad', 'domain']).default('learning').describe('Tipo de memoria'),
                importance: z.number().int().min(1).max(10).default(5).describe('Nivel de importancia (1 a 10) para priorización en prompt'),
                project_id: z.string().optional().describe('ID del proyecto (por defecto el activo)'),
                id: z.string().optional().describe('ID existente si se desea actualizar'),
            },
            annotations: WRITE,
        }, (a) => post('memories', a));
        server.registerTool('forget', {
            description: 'Desactiva o elimina un nodo de memoria de los agentes.',
            inputSchema: {
                memory_id: z.string().describe('ID del nodo de memoria, ej. MEM-A1B2C3D4'),
                hard_delete: z.boolean().default(false).describe('true = eliminación permanente en BD, false = desactivar'),
            },
            annotations: WRITE_DESTRUCTIVE,
        }, (a) => a.hard_delete
            ? post(`memories/${enc(a.memory_id)}/delete`, {})
            : post(`memories/${enc(a.memory_id)}/toggle`, { is_active: false }));
    }
    if (has('projects')) {
        // La API solo expone los proyectos por POST (tasks.php), por eso viven en el servidor de control.
        server.registerTool('list_projects', {
            description: 'Lista los proyectos del tablero (id, nombre, carpeta) e indica cuál está activo. Úsala antes de switch_project.',
            inputSchema: {},
            annotations: READ_ONLY,
        }, () => post('tasks.php', { action: 'list_projects' }));
        server.registerTool('switch_project', {
            description: 'Cambia el proyecto activo del tablero. Desde ese momento las historias, el sprint y la carpeta de trabajo son los de ese proyecto, para todos los clientes conectados.',
            inputSchema: { project_id: z.string().min(1).describe('Id del proyecto, tal como lo devuelve list_projects') },
            annotations: WRITE_DESTRUCTIVE,
        }, (a) => post('tasks.php', { action: 'switch_project', project_id: a.project_id }));
    }
}
