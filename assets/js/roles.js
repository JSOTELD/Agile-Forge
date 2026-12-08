/**
 * AgileForge - Presentación de roles y estados.
 * Un solo lugar para: el nombre corto de un rol, su avatar y el texto legible de un estado.
 *
 * No hay lista cerrada de roles: las etiquetas cortas son OPCIONALES. Un rol que no esté aquí
 * (por ejemplo, uno forjado) se muestra con el nombre y el avatar que entrega la API.
 */
import { appData, escapeHtml } from './state.js';
import { t } from './i18n.js';

/** Etiquetas cortas opcionales (clave i18n → texto por defecto). */
const SHORT_LABELS = {
    director: 'Director',
    creative_director: 'Dir. Creativo',
    lead_architect: 'Arquitecto',
    backend_architect: 'Backend',
    frontend_master: 'Frontend',
    qa_security_guard: 'QA',
    legal_counsel: 'Legal',
    project_manager: 'PM',
    graph_curator: 'Curador Grafo',
    devops_release: 'DevOps & Release',
    data_performance: 'Datos & Perf',
    mcp_integrator: 'Integrador MCP',
    a11y_ux_auditor: 'Auditor A11y/UX',
    tester: 'Tester',
    game_designer: 'Diseño de Juego',
    game_tech_lead: 'Líder Técnico',
    gameplay_programmer: 'Gameplay',
    graphics_programmer: 'Gráficos',
    game_ai_programmer: 'IA de Juego',
    network_programmer: 'Red',
    level_designer: 'Niveles',
    narrative_designer: 'Narrativa',
    technical_artist: 'Arte Técnico',
    audio_designer: 'Audio',
    game_ui_programmer: 'UI de Juego',
    game_tester: 'Tester de Juego',
    story_producer: 'Producción',
    screenwriter: 'Guion',
    worldbuilder: 'Mundo',
    character_writer: 'Personajes',
    dialogue_writer: 'Diálogos',
    script_editor: 'Edición',
    image_designer: 'Imagen',
    concept_artist: 'Concept Art',
    storyboard_artist: 'Storyboard',
    motion_designer: 'Animación',
    voice_director: 'Voces',
    localization_specialist: 'Localización',
};

const STATUS_LABELS = {
    backlog: 'Backlog',
    en_progreso: 'En progreso',
    revision: 'En revisión',
    completada: 'Completada',
};

const PRIORITY_LABELS = {
    critica: 'Crítica',
    alta: 'Alta',
    media: 'Media',
    baja: 'Baja',
};

const SAFE_ID = /^[a-z0-9_]+$/;

// RFC-001: lo que un rol puede hacer viene de sus capacidades (archivos de rol), no de su ID
export const CAPABILITY_LABELS = {
    can_claim_tasks: 'Toma historias',
    can_submit_evidence: 'Entrega a revisión',
    can_review_tasks: 'Dictamina',
    can_approve_dod: 'Aprueba la DoD',
    can_record_adr: 'Registra ADR',
    can_facilitate_sprint: 'Facilita el sprint',
    can_forge_agents: 'Forja agentes',
    can_audit_compliance: 'Audita cumplimiento',
    can_orchestrate: 'Orquesta el equipo',
};

export function roleCan(roleOrId, capability) {
    const role = typeof roleOrId === 'string' ? roleById(roleOrId) : roleOrId;
    return !!role && Array.isArray(role.capabilities) && role.capabilities.includes(capability);
}

export function capabilityLabel(cap) {
    return t(`cap_${cap}`, CAPABILITY_LABELS[cap] || cap);
}

export function roleById(roleId) {
    return (appData.roles || []).find(r => r.id === roleId) || null;
}

/**
 * Roles del equipo de trabajo del proyecto: los que se ofrecen en selectores y en la vista de equipo.
 * appData.roles sigue completo para poder mostrar el historial. keepId conserva un rol ya asignado.
 */
export function teamRoles(keepId = null) {
    return (appData.roles || []).filter(r => r.in_team !== false || r.id === keepId);
}

/** Nombre corto y legible de un rol. Acepta el id o el objeto del rol. */
export function roleLabel(roleOrId) {
    const id = typeof roleOrId === 'string' ? roleOrId : roleOrId?.id;
    const role = typeof roleOrId === 'string' ? roleById(roleOrId) : roleOrId;
    if (id && SHORT_LABELS[id]) return t(`role_${id}`, SHORT_LABELS[id]);
    if (role?.name) return String(role.name);
    return id ? String(id).replace(/_/g, ' ') : t('role_unknown', 'Agente');
}

/** Emoji del rol que entrega la API (respaldo cuando no hay imagen). */
export function roleEmoji(roleOrId) {
    const role = typeof roleOrId === 'string' ? roleById(roleOrId) : roleOrId;
    return role?.avatar || '🤖';
}

/**
 * Avatar del rol como HTML seguro. Usa assets/brand/avatars/<id>.png (o <id>-light.png en tema claro);
 * si la imagen no existe o falla, la sustituye el emoji del rol (ver el listener de errores de abajo).
 * La imagen es decorativa (alt=""): el nombre del rol va siempre en texto junto a ella.
 */
export function avatarFor(roleOrId, size = 24) {
    const id = typeof roleOrId === 'string' ? roleOrId : roleOrId?.id;
    const emoji = roleEmoji(roleOrId);
    const role = typeof roleOrId === 'string' ? roleById(roleOrId) : roleOrId;
    const px = Math.max(12, Math.min(96, parseInt(size, 10) || 24));
    // Los packs de videojuegos e historias no traen imágenes: pedirlas solo generaría errores 404
    if (!id || !SAFE_ID.test(id) || ['videojuegos', 'historias'].includes(role?.role_source)) {
        return `<span class="role-avatar-emoji" aria-hidden="true">${escapeHtml(emoji)}</span>`;
    }
    const isLight = typeof document !== 'undefined' && (
        document.documentElement.classList.contains('theme-light') ||
        document.documentElement.classList.contains('theme-paper') ||
        document.documentElement.getAttribute('data-theme') === 'light' ||
        document.documentElement.getAttribute('data-theme') === 'paper'
    );
    const src = isLight ? `assets/brand/avatars/${id}-light.png` : `assets/brand/avatars/${id}.png`;
    return `<img class="role-avatar" src="${src}" alt="" width="${px}" height="${px}" loading="lazy" decoding="async" data-avatar-id="${id}" data-fallback="${escapeHtml(emoji)}" data-tried-dark="${isLight ? 'false' : 'true'}">`;
}

/** Texto legible de un estado del tablero. */
export function statusLabel(status) {
    return STATUS_LABELS[status] ? t(`status_${status}`, STATUS_LABELS[status]) : String(status || '');
}

/** Texto legible de una prioridad. */
// Datos antiguos guardaban la prioridad en inglés; el servidor ya los migra, esto es la red de seguridad.
const PRIORITY_ALIASES = { critical: 'critica', high: 'alta', medium: 'media', low: 'baja' };

export function normalizePriority(priority) {
    const p = String(priority || '').toLowerCase();
    return PRIORITY_LABELS[p] ? p : (PRIORITY_ALIASES[p] || 'media');
}

export function priorityLabel(priority) {
    const p = normalizePriority(priority);
    return t(`priority_${p}`, PRIORITY_LABELS[p]);
}

// Los eventos "error" de las imágenes no burbujean, pero sí pasan por la fase de captura:
// Listener con fallback en 2 pasos: si falla <id>-light.png intenta <id>.png; si falla también, sustituye por emoji.
if (typeof document !== 'undefined') {
    document.addEventListener('error', (ev) => {
        const img = ev.target;
        if (!(img instanceof HTMLImageElement) || !img.classList.contains('role-avatar')) return;
        const id = img.dataset.avatarId;
        if (id && img.dataset.triedDark !== 'true') {
            img.dataset.triedDark = 'true';
            img.src = `assets/brand/avatars/${id}.png`;
            return;
        }
        const span = document.createElement('span');
        span.className = 'role-avatar-emoji';
        span.setAttribute('aria-hidden', 'true');
        span.textContent = img.dataset.fallback || '🤖';
        img.replaceWith(span);
    }, true);
}
