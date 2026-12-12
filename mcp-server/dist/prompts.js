import { z } from 'zod';
function userPrompt(text) {
    return { messages: [{ role: 'user', content: { type: 'text', text } }] };
}
export function registerPrompts(server, mode) {
    server.registerPrompt('plan-sprint', {
        title: 'Planificar Sprint',
        description: 'Analiza el estado del sprint, backlog, dependencias y memorias antes de priorizar o dividir historias.',
        argsSchema: {
            project: z.string().max(20000).optional().describe('ID de proyecto (por defecto el activo)'),
        },
    }, ({ project }) => userPrompt([
        `Prepara un diagnóstico de planificación de sprint${project ? ` para el proyecto ${project}` : ''}:`,
        '1. Llama a `get_overview` y `get_sprint_status` para revisar columnas, velocidad y bloqueos.',
        '2. Revisa `list_decisions` y `list_memories` para no contradecir ADRs vigentes.',
        '3. Propón las historias prioritarias, señala dependencias bloqueantes (`depends_on`) y riesgos antes de crear o mover historias.',
    ].join('\n')));
    server.registerPrompt('triage-bug', {
        title: 'Triaje de Bug',
        description: 'Busca antecedentes en memorias, ADRs e historias antes de diagnosticar y registrar un bug.',
        argsSchema: {
            symptom: z.string().max(20000).describe('Síntoma o error observado'),
        },
    }, ({ symptom }) => userPrompt([
        `Realiza triaje del siguiente problema: "${symptom}".`,
        '1. Llama a `search_board` con palabras clave del error para localizar historias, memorias o ADRs relacionados.',
        '2. Verifica si ya existe una historia abierta o una decisión previa.',
        '3. Propón causa raíz probable, criterios de aceptación verificables y pruebas de regresión antes de crear la historia.',
    ].join('\n')));
    if (mode !== 'control')
        return;
    server.registerPrompt('pick-next-task', {
        title: 'Tomar Siguiente Historia',
        description: 'Obtiene la siguiente historia desbloqueada para un rol, consulta contexto relevante y reserva archivos.',
        argsSchema: {
            role_key: z.string().max(20000).describe('Rol ejecutor, ej. backend_architect, frontend_master'),
            branch: z.string().max(20000).optional().describe('Rama o worktree git opcional'),
        },
    }, ({ role_key, branch }) => userPrompt([
        `Actúa como el rol \`${role_key}\` en AgileForge:`,
        `1. Llama a \`claim_next_task\` con \`role_key: "${role_key}"\`: elige y bloquea en una sola operación la siguiente historia sin dependencias bloqueantes (con varios directores a la vez, \`get_next_task\` + \`claim_task\` puede chocar).`,
        '2. Si hay historia disponible, llama a `get_task` para leer criterios, DoD y cualquier `handoff` previo.',
        '3. Consulta `search_board` con términos clave de la historia para recuperar memorias y ADRs relevantes.',
        '4. Si te asignaron una historia concreta, tómala con `claim_task`. Reserva los archivos que vas a editar con `reserve_files`' + (branch ? ` (usando branch: "${branch}")` : '') + '.',
        '5. Durante tareas largas renueva con `heartbeat_task`; al terminar entrega con `submit_for_review` adjuntando `files_changed` y `tests_run`.',
    ].join('\n')));
    server.registerPrompt('qa-review', {
        title: 'Revisión Independiente QA',
        description: 'Ejecuta una auditoría independiente de una historia en revisión y emite dictamen con review_task.',
        argsSchema: {
            task_id: z.string().max(20000).describe('ID de la historia en revisión, ej. US-101'),
        },
    }, ({ task_id }) => userPrompt([
        `Realiza una revisión independiente de QA para la historia \`${task_id}\`:`,
        `1. Llama a \`get_task\` con \`task_id: "${task_id}"\` y verifica DoD, archivos declarados, pruebas ejecutadas y eventos.`,
        '2. Usa `search_board` para comprobar que la implementación respeta ADRs y memorias del proyecto.',
        '3. Ejecuta las verificaciones técnicas en el workspace (tests, sintaxis, seguridad) con comandos reales.',
        `4. Emite el dictamen con \`review_task\` (\`reviewer_role: "qa_security_guard"\`), incluyendo \`checklist\` y el bloque \`verification\` (\`commands_run\` y \`notes\`).`,
    ].join('\n')));
    server.registerPrompt('handoff', {
        title: 'Traspaso Estructurado (Handoff)',
        description: 'Empaqueta el estado actual de una historia en un contrato estructurado sin pérdida de contexto.',
        argsSchema: {
            task_id: z.string().max(20000).describe('ID de la historia, ej. US-101'),
            from_role: z.string().max(20000).describe('Rol que entrega'),
            to_role: z.string().max(20000).optional().describe('Rol destino opcional'),
        },
    }, ({ task_id, from_role, to_role }) => userPrompt([
        `Prepara un traspaso estructurado para \`${task_id}\` desde \`${from_role}\`${to_role ? ` hacia \`${to_role}\`` : ''}:`,
        '1. Resume con precisión qué quedó completado y qué falta por hacer.',
        '2. Lista los archivos tocados (`files_touched`), contratos/API cambiados (`contracts_changed`), comandos verificados (`commands_verified`) y riesgos abiertos (`open_risks`).',
        '3. Llama a `handoff_task` para guardar el contrato en el tablero, liberar el lock y liberar las reservas de archivos.',
    ].join('\n')));
}
