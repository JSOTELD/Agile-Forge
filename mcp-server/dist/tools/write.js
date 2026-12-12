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
                assigned_to: z.string().max(20000).describe('Rol ejecutor, ej. backend_architect'),
                user_story: z.string().max(20000).describe('"Como [rol], quiero [acción], para [beneficio]"'),
                dod: z.string().max(20000).describe('Definition of Done verificable'),
                story_points: storyPoints.default(2).describe('Fibonacci: 1, 2, 3, 5, 8 o 13'),
                priority: z.enum(PRIORITIES).default('media'),
                description: z.string().max(20000).optional(),
                skills: z.array(z.string().max(20000)).optional().describe('Skills sugeridas'),
                depends_on: z.array(z.string().max(20000).min(1)).optional().describe('IDs de historias que deben estar completadas antes de poder tomar esta, ej. ["US-001"]'),
            },
            annotations: WRITE,
        }, (a) => post('tasks', { ...a, client: dflt }));
        server.registerTool('claim_task', {
            description: 'Toma una historia del proyecto activo: la asigna a un rol existente, la pasa a en_progreso y la bloquea (lock). Falla con 409 si tiene dependencias sin completar o espera firma humana.',
            inputSchema: {
                task_id: z.string().max(20000),
                role_key: z.string().max(20000).describe('Rol que la toma (debe existir)'),
                client: z.string().max(20000).optional().describe('Cliente, ej. claude-code'),
            },
            annotations: WRITE,
        }, (a) => post(`tasks/${enc(a.task_id)}/claim`, { role_key: a.role_key, client: a.client || dflt }));
        server.registerTool('claim_next_task', {
            description: 'Toma de forma atómica la siguiente historia libre del rol (backlog, sin dependencias pendientes, por prioridad) y la bloquea para este agente. Úsala en vez de get_next_task + claim_task cuando varios directores trabajan a la vez: dos agentes nunca reciben la misma historia. Devuelve task:null si no queda nada.',
            inputSchema: {
                role_key: z.string().max(20000).describe('Rol que la toma (debe existir y poder tomar historias)'),
                project: z.string().max(20000).optional().describe('ID de proyecto (por defecto el activo)'),
                client: z.string().max(20000).optional().describe('Cliente, ej. claude-code o gemini-cli'),
            },
            annotations: WRITE,
        }, (a) => post('tasks/next/claim', { role_key: a.role_key, project: a.project, client: a.client || dflt }));
        server.registerTool('heartbeat_task', {
            description: 'Renueva el lock de una historia en_progreso (TTL 30 min) y extiende sus reservas de archivos activas durante ejecuciones largas. Con el presupuesto agotado responde 409 budget_exceeded y no renueva: entrega lo hecho y pide a un humano que lo amplíe.',
            inputSchema: {
                task_id: z.string().max(20000),
                role_key: z.string().max(20000).describe('Rol dueño del lock'),
                client: z.string().max(20000).optional(),
            },
            annotations: WRITE_IDEMPOTENT,
        }, (a) => post(`tasks/${enc(a.task_id)}/heartbeat`, { role_key: a.role_key, client: a.client || dflt }));
        server.registerTool('submit_plan', {
            description: 'Plan Approval Gate: registra un plan técnico breve (pasos, archivos a tocar y riesgos) antes de escribir código, para revisión rápida y menor fatiga de supervisión.',
            inputSchema: {
                task_id: z.string().max(20000),
                role_key: z.string().max(20000).describe('Rol que propone el plan'),
                summary: z.string().max(20000).min(10).describe('Resumen conciso del enfoque técnico'),
                steps: z.array(z.string().max(20000).min(1)).optional().describe('Pasos ordenados de implementación'),
                files_to_touch: z.array(z.string().max(20000).min(1)).optional().describe('Rutas de archivos previstos'),
                risks: z.array(z.string().max(20000).min(1)).optional().describe('Riesgos o supuestos a validar'),
                client: z.string().max(20000).optional(),
            },
            annotations: WRITE_IDEMPOTENT,
        }, (a) => post(`tasks/${enc(a.task_id)}/plan`, { ...a, client: a.client || dflt }));
        server.registerTool('approve_plan', {
            description: 'Plan Approval Gate: aprueba o solicita ajustes a un plan registrado en una historia.',
            inputSchema: {
                task_id: z.string().max(20000),
                decision: z.enum(['approve', 'request_changes']),
                reviewer_role: z.string().max(20000).describe('Rol revisor (ej. director, lead_architect, qa_security_guard)'),
                notes: z.string().max(20000).optional().describe('Observaciones o condiciones'),
                client: z.string().max(20000).optional(),
            },
            annotations: WRITE_IDEMPOTENT,
        }, (a) => post(`tasks/${enc(a.task_id)}/plan/approve`, { ...a, client: a.client || dflt }));
        server.registerTool('link_git', {
            description: 'Vincula metadatos Git/GitHub (rama, worktree, PR, issue o commit) a una historia del tablero. Solo el agente que la tiene tomada. Cambiar pr_url o branch revoca pr_ready.',
            inputSchema: {
                task_id: z.string().max(20000),
                branch: z.string().max(20000).optional().describe('Nombre de la rama git'),
                worktree_path: z.string().max(20000).optional().describe('Ruta del git worktree'),
                pr_url: z.string().max(20000).optional().describe('URL del Pull Request en GitHub/GitLab'),
                issue_url: z.string().max(20000).optional().describe('URL del Issue en GitHub/GitLab'),
                issue_number: z.number().int().positive().optional().describe('Número del issue'),
                commit_sha: z.string().max(20000).optional().describe('Hash del commit'),
                base: z.string().max(250).optional().describe('Rama base de la historia (destino del PR)'),
                clear: z.array(z.enum(['branch', 'worktree_path', 'pr_url', 'issue_url', 'issue_number', 'commit_sha', 'base'])).max(7).optional()
                    .describe('Campos a borrar de git_meta (p. ej. worktree_path al quitar el worktree). No se puede fijar y borrar el mismo campo.'),
                pr_draft: z.boolean().optional().describe('true si la PR es borrador. Se marca pr_ready al completarse la historia (QA y, si aplica, firma humana); después npm run worktree -- ready ID ejecuta gh pr ready'),
                role_key: z.string().max(20000).optional(),
                client: z.string().max(20000).optional(),
            },
            annotations: WRITE_IDEMPOTENT,
        }, (a) => post(`tasks/${enc(a.task_id)}/git`, { ...a, client: a.client || dflt }));
        server.registerTool('set_task_budget', {
            description: 'Fija o aprieta el presupuesto de coste (USD) de una historia. Aviso al 80 % y bloqueo de nuevas tomas al 100 %. Solo el agente que tiene tomada la historia (403 budget_lock_required) y solo para fijarlo donde no hay o bajarlo; ampliarlo o quitarlo (0) lo decide un humano en el panel web (403 budget_raise_forbidden).',
            inputSchema: {
                task_id: z.string().max(200),
                budget_usd: z.number().min(0).max(100000).describe('Presupuesto en USD; 0 lo elimina'),
                role_key: z.string().max(200).optional(),
            },
            annotations: WRITE_IDEMPOTENT,
        }, (a) => post(`tasks/${enc(a.task_id)}/budget`, { budget_usd: a.budget_usd, role_key: a.role_key }));
        server.registerTool('set_sprint_budget', {
            description: 'Fija o aprieta el presupuesto (USD) del sprint activo del proyecto activo. Al agotarse, ningún agente puede tomar historias de ese sprint. Un agente no puede ampliarlo ni quitarlo: eso lo decide un humano en el panel web.',
            inputSchema: {
                budget_usd: z.number().min(0).max(100000).describe('Presupuesto en USD; 0 = sin límite (solo el panel)'),
                sprint_id: z.string().max(80).optional().describe('Sprint; por defecto el activo'),
            },
            annotations: WRITE_IDEMPOTENT,
        }, (a) => post('sprint/budget', { budget_usd: a.budget_usd, sprint_id: a.sprint_id, client: dflt }));
        server.registerTool('set_task_spec', {
            description: 'Guarda la spec de una historia (requisitos, diseño, subtareas y ADR que respeta). Versiona por hash (reenviar lo mismo no crea versión) y detecta deriva frente al plan aprobado (con los campos cambiados) y a decisiones derogadas. Solo el agente que tiene la historia tomada, y no en revisión ni hecha.',
            inputSchema: {
                task_id: z.string().max(200),
                requirements: z.string().min(1).max(8000).describe('Requisitos y criterios de aceptación'),
                design: z.string().max(8000).optional().describe('Diseño técnico: módulos, datos, contratos'),
                tasks: z.array(z.object({ title: z.string().min(1).max(300), done: z.boolean().optional() })).max(50).optional().describe('Subtareas verificables'),
                decision_ids: z.array(z.string().max(40)).max(30).optional().describe('ADR que la spec respeta, ej. ["ADR-004"]'),
                role_key: z.string().max(200).optional(),
            },
            annotations: WRITE_IDEMPOTENT,
        }, (a) => post(`tasks/${enc(a.task_id)}/spec`, { ...a, client: dflt }));
        server.registerTool('set_spec_task_done', {
            description: 'Marca (o desmarca) como hecha una subtarea de la spec de una historia por su índice (empieza en 0). No cambia el hash de la spec: solo su avance. Devuelve la deriva actualizada.',
            inputSchema: {
                task_id: z.string().max(64),
                index: z.number().int().min(0).max(49).describe('Posición de la subtarea en spec.tasks (0 = primera)'),
                done: z.boolean().default(true),
                role_key: z.string().max(60).optional(),
            },
            annotations: WRITE,
        }, (a) => post(`tasks/${enc(a.task_id)}/spec-task`, { index: a.index, done: a.done, role_key: a.role_key, client: dflt }));
        server.registerTool('import_prd', {
            description: 'Importa un lote de historias (1 a 30) derivadas de un PRD o issues, en una sola transacción (todo o nada). Dependencias por índice relativo del lote ("#0", "#1": solo hacia atrás) o por ID real del mismo proyecto (una inexistente o de otro proyecto da 422). Devuelve graph.waves: oleadas que pueden hacerse en paralelo; al completar una historia, sus dependientes se desbloquean solos.',
            inputSchema: {
                tasks: z.array(z.object({
                    title: z.string().min(5).max(200),
                    assigned_to: z.string().max(20000).describe('Rol ejecutor'),
                    user_story: z.string().max(20000).optional(),
                    dod: z.string().max(20000).optional(),
                    story_points: storyPoints.default(2),
                    priority: z.enum(PRIORITIES).default('media'),
                    description: z.string().max(20000).optional(),
                    depends_on: z.array(z.string().max(200).min(1)).optional().describe('IDs existentes del proyecto o índices relativos "#0", "#1" de historias anteriores del lote'),
                    complexity: z.number().int().min(1).max(10).optional().describe('Complejidad 1-10; si falta se estima con puntos, dependencias y texto'),
                })).min(1).max(30),
                project_id: z.string().max(200).optional().describe('Proyecto destino; por defecto el activo'),
                batch_key: z.string().regex(/^[A-Za-z0-9._:-]{1,100}$/).optional().describe('Clave de idempotencia (p. ej. hash del PRD). Si reintentas con la misma clave recibes el lote ya creado (replayed:true) y no se duplican historias'),
                created_by: z.string().max(20000).optional(),
            },
            annotations: WRITE,
        }, (a) => post('tasks/batch', { ...a, client: dflt }));
        server.registerTool('handoff_task', {
            description: 'Registra un contrato estructurado de traspaso (handoff) entre roles o sesiones, libera el lock y libera las reservas de archivos de la historia.',
            inputSchema: {
                task_id: z.string().max(20000),
                from_role: z.string().max(20000).describe('Rol que entrega el trabajo'),
                to_role: z.string().max(20000).optional().describe('Rol destino opcional (reasigna la historia si se indica)'),
                completed: z.string().max(20000).min(5).describe('Qué quedó terminado y verificado'),
                remaining: z.string().max(20000).min(5).describe('Qué falta exactamente por completar'),
                files_touched: z.array(z.string().max(20000)).optional().describe('Rutas de archivos modificados'),
                contracts_changed: z.array(z.string().max(20000)).optional().describe('Contratos, esquemas o endpoints cambiados'),
                commands_verified: z.array(z.string().max(20000)).optional().describe('Comandos/pruebas ya ejecutados'),
                open_risks: z.array(z.string().max(20000)).optional().describe('Riesgos, bloqueos o decisiones pendientes'),
                client: z.string().max(20000).optional(),
            },
            annotations: WRITE,
        }, (a) => post(`tasks/${enc(a.task_id)}/handoff`, { ...a, client: a.client || dflt }));
        server.registerTool('update_task_status', {
            description: 'Mueve una historia del proyecto activo a backlog o en_progreso con una nota. Para mover a revisión usa submit_for_review. Historias aprobadas por QA o con lock vigente de otro rol no se pueden mover por clientes externos; completar exige client=web.',
            inputSchema: {
                task_id: z.string().max(20000),
                // 'revision' solo se alcanza con submit_for_review: el API lo rechaza aquí para clientes externos (AUD-M)
                status: z.enum(['backlog', 'en_progreso']),
                note: z.string().max(20000).min(5).describe('Motivo del cambio'),
                role_key: z.string().max(20000).optional().describe('Rol que cambia el estado'),
                client: z.string().max(20000).optional(),
            },
            annotations: WRITE,
        }, (a) => post(`tasks/${enc(a.task_id)}/status`, { status: a.status, note: a.note, role: a.role_key, client: a.client || dflt }));
        server.registerTool('add_comment', {
            description: 'Añade un comentario o reporte de avance a una historia del proyecto activo (máximo 5000 caracteres, rol existente).',
            inputSchema: {
                task_id: z.string().max(20000),
                role: z.string().max(20000).describe('Rol autor (debe existir)'),
                content: z.string().min(1).max(5000).describe('Contenido del comentario (máximo 5000 caracteres)'),
                name: z.string().max(20000).optional(),
                avatar: z.string().max(20000).optional(),
            },
            annotations: WRITE,
        }, (a) => post(`tasks/${enc(a.task_id)}/comments`, { role: a.role, content: a.content, name: a.name || a.role, avatar: a.avatar || '💬' }));
        server.registerTool('submit_for_review', {
            description: 'Entrega una historia del proyecto activo a revisión con evidencia verificable (archivos, pruebas ejecutadas y resumen de al menos 20 caracteres). Libera automáticamente las reservas de archivos. Acepta verify_git y telemetría usage opcional.',
            inputSchema: {
                task_id: z.string().max(20000),
                role_key: z.string().max(20000).describe('Rol que entrega'),
                files_changed: z.array(z.string().max(20000)),
                tests_run: z.array(z.string().max(20000)).min(1).describe('Pruebas ejecutadas y su resultado (mínimo 1), ej. "npm test: 24 ok"'),
                summary: z.string().max(20000).min(20).describe('Resumen detallado de la entrega (mínimo 20 caracteres)'),
                verify_git: z.boolean().optional().describe('true = comprueba que los archivos declarados existen en el workspace del proyecto'),
                acknowledge_drift: z.string().max(2000).optional().describe('Solo si la spec tiene deriva (ADR derogada o spec cambiada tras aprobar el plan): motivo de al menos 20 caracteres por el que se entrega igualmente. Queda en la evidencia para QA.'),
                usage: z.object({
                    provider: z.string().max(20000).optional(),
                    model: z.string().max(20000).min(1),
                    input_tokens: z.number().int().min(0).max(10_000_000).default(0),
                    output_tokens: z.number().int().min(0).max(10_000_000).default(0),
                    estimated_cost_usd: z.number().min(0).max(1000).default(0),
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
                ...(a.acknowledge_drift ? { acknowledge_drift: a.acknowledge_drift } : {}),
                ...(a.usage ? { usage: a.usage } : {}),
            },
        }));
        server.registerTool('review_task', {
            description: 'Dictamina una historia en revisión. approve exige que el revisor sea QA (qa_security_guard), distinto de quien la tomó, evidencia previa, tiempo mínimo transcurrido y verification (commands_run como cadenas y notes). Con firma humana activa la historia permanece en revisión hasta la firma en el panel web. No se puede aprobar dos veces.',
            inputSchema: {
                task_id: z.string().max(20000),
                decision: z.enum(['approve', 'request_changes']),
                checklist: z.array(z.string().max(20000)).describe('Criterios DoD verificados'),
                reviewer_role: z.string().max(20000).describe('Normalmente qa_security_guard'),
                verification: z.object({
                    commands_run: z.array(z.string().max(20000)).min(1).describe('Comandos ejecutados para verificar'),
                    notes: z.string().max(20000).min(30).describe('Notas de verificación (mínimo 30 caracteres)'),
                    drift_note: z.string().max(2000).optional().describe('Obligatorio para aprobar si la spec tiene deriva: por qué se acepta (mínimo 20 caracteres).'),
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
                task_id: z.string().max(20000),
                role_key: z.string().max(20000).describe('Rol que reserva los archivos'),
                files: z.array(z.string().max(20000).min(1)).min(1).describe('Rutas relativas de archivos a reservar'),
                ttl_minutes: z.number().int().min(5).max(240).default(60).describe('Duración de la reserva en minutos (5..240)'),
                branch: z.string().max(20000).optional().describe('Rama git asociada'),
                worktree_path: z.string().max(20000).optional().describe('Ruta del git worktree asociado'),
                client: z.string().max(20000).optional(),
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
                task_id: z.string().max(20000),
                role_key: z.string().max(20000).optional().describe('Rol que tiene la historia (no hace falta si este mismo agente la tomó)'),
                files: z.array(z.string().max(20000).min(1)).optional().describe('Rutas específicas a liberar (si se omite, libera todas las de la historia)'),
            },
            annotations: WRITE,
        }, (a) => post(`tasks/${enc(a.task_id)}/leases/release`, { role_key: a.role_key, files: a.files }));
        server.registerTool('check_leases', {
            description: 'Comprueba si tocar estos archivos choca con reservas de otras historias (lo que hace el hook pre-commit). Libera antes las reservas caducadas o de historias cerradas.',
            inputSchema: {
                files: z.array(z.string().min(1).max(1000)).min(1).max(500).describe('Rutas relativas a la raíz del repositorio'),
                task_id: z.string().max(200).optional().describe('Historia propia: sus reservas no cuentan como conflicto'),
                project: z.string().max(200).optional(),
            },
            annotations: READ_ONLY,
        }, (a) => post('leases/check', { ...a, client: dflt }));
    }
    if (has('meetings')) {
        server.registerTool('start_meeting', {
            description: 'Abre una sala de reunión entre roles existentes (brainstorming, decision, compliance o daily).',
            inputSchema: {
                meeting_type: z.enum(['brainstorming', 'decision', 'compliance', 'daily']),
                topic: z.string().max(20000).min(5),
                participants: z.array(z.string().max(20000)).min(2).describe('Roles participantes (deben existir)'),
                title: z.string().max(20000).optional(),
            },
            annotations: WRITE,
        }, (a) => post('meetings', a));
        server.registerTool('add_meeting_turn', {
            description: 'Registra la intervención de un rol existente en una reunión abierta.',
            inputSchema: {
                meeting_id: z.string().max(20000),
                role_id: z.string().max(20000).describe('Rol que interviene (debe existir)'),
                statement: z.string().max(20000).min(10),
                name: z.string().max(20000).optional(),
                alias: z.string().max(20000).optional(),
                avatar: z.string().max(20000).optional(),
                ai_model: z.string().max(20000).optional(),
            },
            annotations: WRITE,
        }, (a) => { const { meeting_id, ...turn } = a; return post(`meetings/${enc(meeting_id)}/turns`, turn); });
        server.registerTool('close_meeting', {
            description: 'Cierra la reunión con resumen, resolución y, opcionalmente, historias derivadas asignadas a roles existentes.',
            inputSchema: {
                meeting_id: z.string().max(20000),
                summary: z.string().max(20000).min(15),
                resolution: z.string().max(20000).min(10),
                action_items: z.array(z.object({
                    title: z.string().max(20000),
                    assigned_to: z.string().max(20000).describe('Rol asignado (debe existir)'),
                    story_points: storyPoints.default(2),
                    priority: z.enum(PRIORITIES).default('media'),
                    user_story: z.string().max(20000).optional(),
                    dod: z.string().max(20000).optional(),
                })).optional(),
            },
            annotations: WRITE,
        }, (a) => { const { meeting_id, ...data } = a; return post(`meetings/${enc(meeting_id)}/close`, data); });
    }
    if (has('decisions')) {
        server.registerTool('record_decision', {
            description: 'Registra una decisión de arquitectura (ADR).',
            inputSchema: {
                title: z.string().max(20000).min(5),
                context: z.string().max(20000).min(10),
                decision: z.string().max(20000).min(10),
                consequences: z.string().max(20000).min(10),
                status: z.enum(['proposed', 'accepted', 'superseded', 'deprecated', 'rejected']).default('accepted')
                    .describe('superseded/deprecated/rejected avisan a las historias abiertas que citan la ADR (spec_drift_detected)'),
                project_id: z.string().max(20000).optional().describe('ID del proyecto (por defecto el activo)'),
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
                project_id: z.string().max(20000).optional().describe('Proyecto; por defecto el activo'),
            },
            annotations: WRITE_DESTRUCTIVE,
        }, (a) => post('sprint/start', a));
        server.registerTool('report_usage', {
            description: 'Registra consumo de tokens y costo estimado de un cliente MCP externo en el sprint del proyecto de la historia. Con task_id hace falta tener la historia tomada (403 si no). El servidor calcula el coste con su tabla de precios por modelo y cuenta el mayor entre ese y el declarado (cost_source). Si la historia va al 80 % o más de su presupuesto (o del sprint) la respuesta trae budget_warning y budget_exceeded: léelos y detente al agotarse.',
            inputSchema: {
                model: z.string().max(20000).min(1).describe('Modelo usado, ej. claude-sonnet-4-6 o gemini-2.5-pro'),
                provider: z.string().max(20000).default('external').describe('Proveedor, ej. anthropic, google, openai'),
                role_key: z.string().max(20000).default('mcp_agent').describe('Rol ejecutor'),
                task_id: z.string().max(20000).optional().describe('Historia asociada, ej. US-101'),
                input_tokens: z.number().int().min(0).max(10_000_000).default(0),
                output_tokens: z.number().int().min(0).max(10_000_000).default(0),
                estimated_cost_usd: z.number().min(0).max(1000).default(0),
            },
            annotations: WRITE,
        }, (a) => post('usage', a));
        const hexId = (n) => z.string().regex(new RegExp(`^[0-9a-fA-F]{${n}}$`));
        server.registerTool('record_spans', {
            description: 'Registra spans de herramientas de un agente externo (formato OTel GenAI) en la traza de la historia. El servidor MCP de AgileForge ya traza solo sus propias herramientas.',
            inputSchema: {
                spans: z.array(z.object({
                    trace_id: hexId(32),
                    span_id: hexId(16),
                    parent_span_id: hexId(16).optional(),
                    name: z.string().min(1).max(120),
                    start_ns: z.union([z.string().regex(/^\d{1,20}$/), z.number().int().min(0)]),
                    end_ns: z.union([z.string().regex(/^\d{1,20}$/), z.number().int().min(0)]),
                    status: z.enum(['ok', 'error']).default('ok'),
                    task_id: z.string().max(200).optional(),
                    attributes: z.record(z.union([z.string().max(500), z.number(), z.boolean()])).optional(),
                })).min(1).max(200),
                role_key: z.string().max(200).optional(),
            },
            annotations: WRITE,
        }, (a) => post('spans', a));
    }
    if (has('memory')) {
        server.registerTool('remember', {
            description: 'Guarda o actualiza un nodo de memoria interna del proyecto para un rol específico o para todo el equipo.',
            inputSchema: {
                title: z.string().min(3).max(200).describe('Título o concepto clave'),
                content: z.string().max(20000).min(5).describe('Detalle de la memoria, lección aprendida, avance o nota de dominio'),
                role_id: z.string().max(20000).default('all').describe('Rol asociado (ej. backend_architect, lead_architect) o "all"'),
                node_type: z.enum(['progress', 'decision', 'learning', 'scratchpad', 'domain']).default('learning').describe('Tipo de memoria'),
                importance: z.number().int().min(1).max(10).default(5).describe('Nivel de importancia (1 a 10) para priorización en prompt'),
                project_id: z.string().max(20000).optional().describe('ID del proyecto (por defecto el activo)'),
                id: z.string().max(20000).optional().describe('ID existente si se desea actualizar'),
            },
            annotations: WRITE,
        }, (a) => post('memories', a));
        server.registerTool('forget', {
            description: 'Desactiva o elimina un nodo de memoria de los agentes.',
            inputSchema: {
                memory_id: z.string().max(20000).describe('ID del nodo de memoria, ej. MEM-A1B2C3D4'),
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
            inputSchema: { project_id: z.string().max(20000).min(1).describe('Id del proyecto, tal como lo devuelve list_projects') },
            annotations: WRITE_DESTRUCTIVE,
        }, (a) => post('tasks.php', { action: 'switch_project', project_id: a.project_id }));
    }
}
