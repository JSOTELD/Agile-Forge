/**
 * Descubrimiento de configuración (ver contrato API ↔ MCP ↔ Vista).
 * Orden: 1) variables de entorno, 2) $AGILEFORGE_HOME/.env, 3) .env hacia arriba
 * desde el proyecto y el cwd (máx. 6 niveles), 4) ~/.agileforge/config.json, 5) valor por defecto.
 * Un valor vacío o con "${" sin expandir cuenta como ausente. El token nunca se imprime.
 */
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';

export type Mode = 'control' | 'vista';

export type ToolsetGroup = 'tasks' | 'memory' | 'meetings' | 'decisions' | 'projects' | 'sprint' | 'roles' | 'search' | 'leases' | 'standards';

const TOOLSET_PRESETS: Record<string, ToolsetGroup[]> = {
  dev: ['tasks', 'leases', 'memory', 'search', 'roles', 'sprint', 'standards'],
  qa: ['tasks', 'memory', 'search', 'decisions', 'roles', 'leases', 'standards'],
  pm: ['tasks', 'sprint', 'meetings', 'decisions', 'memory', 'projects', 'search', 'roles', 'standards'],
  observer: ['tasks', 'sprint', 'meetings', 'decisions', 'memory', 'search', 'leases', 'standards'],
};

const VALID_GROUPS = new Set<string>(['tasks', 'memory', 'meetings', 'decisions', 'projects', 'sprint', 'roles', 'search', 'leases', 'standards']);

export function parseToolsets(raw: string): Set<string> | null {
  const cleaned = raw.trim().toLowerCase();
  if (!cleaned || cleaned === 'all' || cleaned === 'full' || cleaned === '*') return null;
  const out = new Set<string>();
  for (const part of cleaned.split(',').map((s) => s.trim()).filter(Boolean)) {
    if (part === 'all' || part === 'full' || part === '*') return null;
    if (TOOLSET_PRESETS[part]) {
      for (const g of TOOLSET_PRESETS[part]) out.add(g);
    } else if (VALID_GROUPS.has(part)) {
      out.add(part);
    }
  }
  return out.size > 0 ? out : null;
}

export function toolsetEnabled(cfg: Config, group: ToolsetGroup): boolean {
  return cfg.toolsets === null || cfg.toolsets.has(group);
}

export interface Config {
  mode: Mode;
  apiUrl: string;
  urlOrigin: string;
  token: string;
  tokenOrigin: string;
  tokenKind: 'completo' | 'vista' | 'ninguno';
  client: string;
  /** Identidad del agente concreto (varios directores del mismo rol en paralelo). */
  agentId: string;
  /** Clave secreta del agente: el servidor la exige junto al agent_id (nadie más puede usar ese id). */
  agentKey: string;
  engineTools: boolean;
  toolsets: Set<string> | null;
  toolsetsRaw: string;
  /** Aviso de configuración ilegible (p. ej. ~/.agileforge/config.json con JSON inválido); '' si no hay. */
  configWarning: string;
}

export const DEFAULT_API_URL = 'http://localhost/Open-to-code/api';
const MAX_LEVELS = 6;

function clean(v: unknown): string {
  if (typeof v !== 'string') return '';
  const s = v.trim().replace(/^["']|["']$/g, '').trim();
  return s === '' || s.includes('${') ? '' : s;
}

/** Lee un archivo de texto sin el BOM UTF-8 que añaden Notepad y PowerShell 5.1 (Set-Content -Encoding utf8). */
export function readTextNoBom(file: string): string {
  return fs.readFileSync(file, 'utf8').replace(/^﻿/, '');
}

function parseEnvFile(file: string): Record<string, string> {
  const out: Record<string, string> = {};
  try {
    for (const line of readTextNoBom(file).split(/\r?\n/)) {
      const m = line.match(/^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*)$/);
      if (!m) continue;
      let val = m[2];
      if (!/^["']/.test(val)) val = val.replace(/\s+#.*$/, '');
      const c = clean(val);
      if (c) out[m[1]] = c;
    }
  } catch {
    /* ilegible: se ignora */
  }
  return out;
}

function tokenKeys(mode: Mode): string[] {
  return mode === 'vista' ? ['AGILEFORGE_VIEW_TOKEN', 'AGILEFORGE_API_TOKEN'] : ['AGILEFORGE_API_TOKEN'];
}

function pickToken(src: Record<string, string>, mode: Mode): { token: string; key: string } | null {
  for (const key of tokenKeys(mode)) if (src[key]) return { token: src[key], key };
  return null;
}

function kindOf(key: string): 'completo' | 'vista' {
  return key === 'AGILEFORGE_VIEW_TOKEN' || key === 'view_token' ? 'vista' : 'completo';
}

function findUp(startDir: string, mode: Mode): { file: string; vars: Record<string, string> } | null {
  let dir = path.resolve(startDir);
  for (let i = 0; i < MAX_LEVELS; i++) {
    const file = path.join(dir, '.env');
    if (fs.existsSync(file)) {
      const vars = parseEnvFile(file);
      if (pickToken(vars, mode)) return { file, vars };
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

/** true si la URL apunta a localhost, 127.0.0.0/8 o ::1. */
export function isLoopbackUrl(raw: string): boolean {
  try {
    const h = new URL(raw).hostname.toLowerCase().replace(/^\[|\]$/g, '');
    return h === 'localhost' || h === '::1' || /^127(\.\d{1,3}){3}$/.test(h);
  } catch {
    return false;
  }
}

export function loadConfig(mode: Mode): Config {
  const env = process.env;
  let url = '';
  let urlOrigin = '';
  let token = '';
  let tokenOrigin = '';
  let tokenKind: Config['tokenKind'] = 'ninguno';
  let configJsonError = '';

  // AUD-M-02: una URL leída de un .env de archivo (no del entorno ni de config.json del usuario) solo se acepta
  // si apunta a loopback; si no, un repositorio clonado podría desviar el Bearer token a un host ajeno.
  const allowRemote = clean(env.AGILEFORGE_ALLOW_REMOTE_API) === '1';
  const setUrl = (v: string | undefined, origin: string, fromProjectFile = false) => {
    if (!url && v && fromProjectFile && !allowRemote && !isLoopbackUrl(v)) {
      process.stderr.write(`AgileForge: se ignora AGILEFORGE_API_URL no local de ${origin} (usa AGILEFORGE_ALLOW_REMOTE_API=1 si es intencional).\n`);
      return;
    }
    if (!url && v) {
      url = v;
      urlOrigin = origin;
    }
  };
  const setToken = (src: Record<string, string>, origin: string) => {
    if (token) return;
    const p = pickToken(src, mode);
    if (p) {
      token = p.token;
      tokenOrigin = origin;
      tokenKind = kindOf(p.key);
    }
  };

  // 1. Entorno
  const envVars: Record<string, string> = {};
  for (const k of ['AGILEFORGE_API_URL', 'AGILEFORGE_API_TOKEN', 'AGILEFORGE_VIEW_TOKEN']) {
    const c = clean(env[k]);
    if (c) envVars[k] = c;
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
  const seen = new Set<string>();
  for (const s of starts) {
    if (seen.has(s)) continue;
    seen.add(s);
    const found = findUp(s, mode);
    if (found) {
      setUrl(found.vars.AGILEFORGE_API_URL, found.file, true);
      setToken(found.vars, found.file);
    }
    if (url && token) break;
  }

  // 4. ~/.agileforge/config.json
  if (!url || !token) {
    const file = path.join(os.homedir(), '.agileforge', 'config.json');
    try {
      if (fs.existsSync(file)) {
        const j = JSON.parse(readTextNoBom(file)) as Record<string, unknown>;
        setUrl(clean(j.api_url), file);
        const vars: Record<string, string> = {};
        const vt = clean(j.view_token);
        const at = clean(j.api_token);
        if (vt) vars.AGILEFORGE_VIEW_TOKEN = vt;
        if (at) vars.AGILEFORGE_API_TOKEN = at;
        // en modo control el token de vista no sirve: pickToken solo mira las claves del modo
        setToken(vars, file);
      }
    } catch (e) {
      configJsonError = `${file} no es JSON válido (${(e as Error).message})`;
      process.stderr.write(`AgileForge: se ignora ${configJsonError}.\n`);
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
    ...agentIdentity(clean(env.AGILEFORGE_AGENT_ID), clean(env.AGILEFORGE_CLIENT) || 'claude-code', clean(env.AGILEFORGE_AGENT_KEY)),
    engineTools: clean(env.AGILEFORGE_ENGINE_TOOLS).toLowerCase() === 'on',
    toolsets,
    toolsetsRaw: toolsets ? [...toolsets].sort().join(',') : 'all',
    configWarning: configJsonError,
  };
}

/**
 * Identidad del agente: AGILEFORGE_AGENT_ID si es válida; si no, `<cliente>-<pid>-<aleatorio>`.
 * El servidor la usa para que dos directores del mismo rol no se pisen los locks.
 */
export function agentIdFrom(raw: string, client: string): string {
  if (/^[A-Za-z0-9._:@/-]{1,120}$/.test(raw)) return raw;
  const base = client.replace(/[^A-Za-z0-9._:@/-]/g, '').slice(0, 60) || 'agente';
  return `${base}-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
}

const AGENT_FILE_TTL_MS = 7 * 24 * 3600 * 1000;
const newAgentKey = (): string => crypto.randomBytes(32).toString('hex');
const validKey = (k: unknown): k is string => typeof k === 'string' && k.length >= 16 && k.length <= 200;

/** Carpeta donde se guarda la identidad de cada agente (~/.agileforge/agents o AGILEFORGE_AGENT_DIR). */
function agentDir(): string {
  return clean(process.env.AGILEFORGE_AGENT_DIR) || path.join(os.homedir(), '.agileforge', 'agents');
}

function readIdentity(file: string): { agent_id?: unknown; agent_key?: unknown } | null {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

/** Borra identidades sin uso desde hace más de 7 días (las de procesos que ya no existen). */
function pruneIdentities(dir: string): void {
  try {
    const now = Date.now();
    for (const name of fs.readdirSync(dir)) {
      const file = path.join(dir, name);
      if (name.endsWith('.json') && now - fs.statSync(file).mtimeMs > AGENT_FILE_TTL_MS) fs.unlinkSync(file);
    }
  } catch (e) {
    process.stderr.write(`AgileForge: no se pudieron limpiar identidades viejas en ${dir}: ${(e as Error).message}\n`);
  }
}

/**
 * Identidad del agente (agent_id + clave secreta), persistida en disco para que reiniciar el servidor MCP
 * no cambie de agente ni pierda el lock de la historia que tenía:
 * - con AGILEFORGE_AGENT_ID, la clave se guarda por ese id;
 * - sin él, por cliente y proceso padre (la sesión de Claude Code / Gemini CLI que lanza el MCP).
 * AGILEFORGE_AGENT_KEY fija la clave a mano. Si el disco falla, la identidad vive solo en memoria.
 */
export function agentIdentity(rawId: string, client: string, rawKey = ''): { agentId: string; agentKey: string } {
  const dir = agentDir();
  const explicit = /^[A-Za-z0-9._:@/-]{1,120}$/.test(rawId);
  const slug = (s: string) => s.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 100);
  const file = path.join(dir, explicit ? `id-${slug(rawId)}.json` : `${slug(client)}-${process.ppid}.json`);
  const saved = readIdentity(file);
  const agentId = explicit ? rawId : (typeof saved?.agent_id === 'string' && agentIdFrom(saved.agent_id, client) === saved.agent_id ? saved.agent_id : agentIdFrom('', client));
  const agentKey = validKey(rawKey) ? rawKey : (validKey(saved?.agent_key) && (explicit || saved?.agent_id === agentId) ? saved.agent_key : newAgentKey());
  try {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    pruneIdentities(dir);
    fs.writeFileSync(file, JSON.stringify({ agent_id: agentId, agent_key: agentKey }), { mode: 0o600 });
  } catch (e) {
    process.stderr.write(`AgileForge: no se pudo guardar la identidad del agente en ${file}: ${(e as Error).message}. Al reiniciar será otro agente.\n`);
  }
  return { agentId, agentKey };
}

/** Modo pedido por AGILEFORGE_MODE (el bundle completo puede degradarse a lector, nunca al revés). */
export function envWantsView(): boolean {
  return ['view', 'viewer', 'vista', 'readonly', 'lector'].includes(clean(process.env.AGILEFORGE_MODE).toLowerCase());
}
