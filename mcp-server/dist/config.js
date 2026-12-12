/**
 * Descubrimiento de configuración (ver contrato API ↔ MCP ↔ Vista).
 * Orden: 1) variables de entorno, 2) $AGILEFORGE_HOME/.env, 3) .env hacia arriba
 * desde el proyecto y el cwd (máx. 6 niveles), 4) ~/.agileforge/config.json, 5) valor por defecto.
 * Un valor vacío o con "${" sin expandir cuenta como ausente. El token nunca se imprime.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
const TOOLSET_PRESETS = {
    dev: ['tasks', 'leases', 'memory', 'search', 'roles', 'sprint', 'standards'],
    qa: ['tasks', 'memory', 'search', 'decisions', 'roles', 'leases', 'standards'],
    pm: ['tasks', 'sprint', 'meetings', 'decisions', 'memory', 'projects', 'search', 'roles', 'standards'],
    observer: ['tasks', 'sprint', 'meetings', 'decisions', 'memory', 'search', 'leases', 'standards'],
};
const VALID_GROUPS = new Set(['tasks', 'memory', 'meetings', 'decisions', 'projects', 'sprint', 'roles', 'search', 'leases', 'standards']);
export function parseToolsets(raw) {
    const cleaned = raw.trim().toLowerCase();
    if (!cleaned || cleaned === 'all' || cleaned === 'full' || cleaned === '*')
        return null;
    const out = new Set();
    for (const part of cleaned.split(',').map((s) => s.trim()).filter(Boolean)) {
        if (part === 'all' || part === 'full' || part === '*')
            return null;
        if (TOOLSET_PRESETS[part]) {
            for (const g of TOOLSET_PRESETS[part])
                out.add(g);
        }
        else if (VALID_GROUPS.has(part)) {
            out.add(part);
        }
    }
    return out.size > 0 ? out : null;
}
export function toolsetEnabled(cfg, group) {
    return cfg.toolsets === null || cfg.toolsets.has(group);
}
export const DEFAULT_API_URL = 'http://localhost/Open-to-code/api';
const MAX_LEVELS = 6;
function clean(v) {
    if (typeof v !== 'string')
        return '';
    const s = v.trim().replace(/^["']|["']$/g, '').trim();
    return s === '' || s.includes('${') ? '' : s;
}
function parseEnvFile(file) {
    const out = {};
    try {
        for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
            const m = line.match(/^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*)$/);
            if (!m)
                continue;
            let val = m[2];
            if (!/^["']/.test(val))
                val = val.replace(/\s+#.*$/, '');
            const c = clean(val);
            if (c)
                out[m[1]] = c;
        }
    }
    catch {
        /* ilegible: se ignora */
    }
    return out;
}
function tokenKeys(mode) {
    return mode === 'vista' ? ['AGILEFORGE_VIEW_TOKEN', 'AGILEFORGE_API_TOKEN'] : ['AGILEFORGE_API_TOKEN'];
}
function pickToken(src, mode) {
    for (const key of tokenKeys(mode))
        if (src[key])
            return { token: src[key], key };
    return null;
}
function kindOf(key) {
    return key === 'AGILEFORGE_VIEW_TOKEN' || key === 'view_token' ? 'vista' : 'completo';
}
function findUp(startDir, mode) {
    let dir = path.resolve(startDir);
    for (let i = 0; i < MAX_LEVELS; i++) {
        const file = path.join(dir, '.env');
        if (fs.existsSync(file)) {
            const vars = parseEnvFile(file);
            if (pickToken(vars, mode))
                return { file, vars };
        }
        const parent = path.dirname(dir);
        if (parent === dir)
            break;
        dir = parent;
    }
    return null;
}
/** true si la URL apunta a localhost, 127.0.0.0/8 o ::1. */
export function isLoopbackUrl(raw) {
    try {
        const h = new URL(raw).hostname.toLowerCase().replace(/^\[|\]$/g, '');
        return h === 'localhost' || h === '::1' || /^127(\.\d{1,3}){3}$/.test(h);
    }
    catch {
        return false;
    }
}
export function loadConfig(mode) {
    const env = process.env;
    let url = '';
    let urlOrigin = '';
    let token = '';
    let tokenOrigin = '';
    let tokenKind = 'ninguno';
    // AUD-M-02: una URL leída de un .env de archivo (no del entorno ni de config.json del usuario) solo se acepta
    // si apunta a loopback; si no, un repositorio clonado podría desviar el Bearer token a un host ajeno.
    const allowRemote = clean(env.AGILEFORGE_ALLOW_REMOTE_API) === '1';
    const setUrl = (v, origin, fromProjectFile = false) => {
        if (!url && v && fromProjectFile && !allowRemote && !isLoopbackUrl(v)) {
            process.stderr.write(`AgileForge: se ignora AGILEFORGE_API_URL no local de ${origin} (usa AGILEFORGE_ALLOW_REMOTE_API=1 si es intencional).\n`);
            return;
        }
        if (!url && v) {
            url = v;
            urlOrigin = origin;
        }
    };
    const setToken = (src, origin) => {
        if (token)
            return;
        const p = pickToken(src, mode);
        if (p) {
            token = p.token;
            tokenOrigin = origin;
            tokenKind = kindOf(p.key);
        }
    };
    // 1. Entorno
    const envVars = {};
    for (const k of ['AGILEFORGE_API_URL', 'AGILEFORGE_API_TOKEN', 'AGILEFORGE_VIEW_TOKEN']) {
        const c = clean(env[k]);
        if (c)
            envVars[k] = c;
    }
    setUrl(envVars.AGILEFORGE_API_URL, 'variable de entorno AGILEFORGE_API_URL');
    setToken(envVars, 'variable de entorno');
    // 2. $AGILEFORGE_HOME/.env
    const home = clean(env.AGILEFORGE_HOME);
    if (home) {
        const file = path.join(home, '.env');
        if (fs.existsSync(file)) {
            const vars = parseEnvFile(file);
            setUrl(vars.AGILEFORGE_API_URL, `${file} (AGILEFORGE_HOME)`);
            setToken(vars, `${file} (AGILEFORGE_HOME)`);
        }
    }
    // 3. .env hacia arriba (proyecto y cwd)
    const starts = [clean(env.AGILEFORGE_PROJECT_DIR), clean(env.CLAUDE_PROJECT_DIR), process.cwd()].filter(Boolean);
    const seen = new Set();
    for (const s of starts) {
        if (seen.has(s))
            continue;
        seen.add(s);
        const found = findUp(s, mode);
        if (found) {
            setUrl(found.vars.AGILEFORGE_API_URL, found.file, true);
            setToken(found.vars, found.file);
        }
        if (url && token)
            break;
    }
    // 4. ~/.agileforge/config.json
    if (!url || !token) {
        const file = path.join(os.homedir(), '.agileforge', 'config.json');
        try {
            if (fs.existsSync(file)) {
                const j = JSON.parse(fs.readFileSync(file, 'utf8'));
                setUrl(clean(j.api_url), file);
                const vars = {};
                const vt = clean(j.view_token);
                const at = clean(j.api_token);
                if (vt)
                    vars.AGILEFORGE_VIEW_TOKEN = vt;
                if (at)
                    vars.AGILEFORGE_API_TOKEN = at;
                // en modo control el token de vista no sirve: pickToken solo mira las claves del modo
                setToken(vars, file);
            }
        }
        catch {
            /* JSON inválido: se ignora */
        }
    }
    // 5. Defecto
    if (!url) {
        url = DEFAULT_API_URL;
        urlOrigin = 'valor por defecto';
    }
    const toolsetsRaw = clean(env.AGILEFORGE_TOOLSETS);
    const toolsets = parseToolsets(toolsetsRaw);
    return {
        mode,
        apiUrl: url.replace(/\/+$/, ''),
        urlOrigin,
        token,
        tokenOrigin: token ? tokenOrigin : 'no configurado',
        tokenKind,
        client: clean(env.AGILEFORGE_CLIENT) || 'claude-code',
        agentId: agentIdFrom(clean(env.AGILEFORGE_AGENT_ID), clean(env.AGILEFORGE_CLIENT) || 'claude-code'),
        engineTools: clean(env.AGILEFORGE_ENGINE_TOOLS).toLowerCase() === 'on',
        toolsets,
        toolsetsRaw: toolsets ? [...toolsets].sort().join(',') : 'all',
    };
}
/**
 * Identidad del agente: AGILEFORGE_AGENT_ID si es válida; si no, `<cliente>-<pid>-<aleatorio>`.
 * El servidor la usa para que dos directores del mismo rol no se pisen los locks.
 */
export function agentIdFrom(raw, client) {
    if (/^[A-Za-z0-9._:@/-]{1,120}$/.test(raw))
        return raw;
    const base = client.replace(/[^A-Za-z0-9._:@/-]/g, '').slice(0, 60) || 'agente';
    return `${base}-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
}
/** Modo pedido por AGILEFORGE_MODE (el bundle completo puede degradarse a lector, nunca al revés). */
export function envWantsView() {
    return ['view', 'viewer', 'vista', 'readonly', 'lector'].includes(clean(process.env.AGILEFORGE_MODE).toLowerCase());
}
