import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const VERSION = '4.0.0';

export type ToolsetGroup =
  | 'tasks'
  | 'memory'
  | 'meetings'
  | 'decisions'
  | 'projects'
  | 'sprint'
  | 'roles'
  | 'search'
  | 'leases'
  | 'standards';

const PRESETS: Record<string, ToolsetGroup[]> = {
  dev: ['tasks', 'leases', 'memory', 'search', 'roles', 'sprint', 'standards'],
  qa: ['tasks', 'memory', 'search', 'decisions', 'roles', 'leases', 'standards'],
  pm: ['tasks', 'sprint', 'meetings', 'decisions', 'memory', 'projects', 'search', 'roles', 'standards'],
  observer: ['tasks', 'sprint', 'meetings', 'decisions', 'memory', 'search', 'leases', 'standards'],
};

const VALID_GROUPS = new Set<string>([
  'tasks', 'memory', 'meetings', 'decisions', 'projects', 'sprint', 'roles', 'search', 'leases', 'standards',
]);

export interface AppConfig {
  rootDir: string;
  dbPath: string;
  host: string;
  port: number;
  apiToken: string;
  viewToken: string;
  toolsets: Set<string> | null;
  toolsetsRaw: string;
  minReviewSeconds: number;
}

export function resolveRootDir(): string {
  const envHome = (process.env.AGILEFORGE_HOME || '').trim();
  if (envHome && fs.existsSync(path.join(envHome, 'standards'))) return path.resolve(envHome);
  let dir = path.dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i++) {
    if (fs.existsSync(path.join(dir, 'standards')) && fs.existsSync(path.join(dir, 'packs'))) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
}

function parseEnvFile(file: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!fs.existsSync(file)) return out;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*)$/);
    if (!m) continue;
    let val = m[2].trim();
    if (!/^["']/.test(val)) val = val.replace(/\s+#.*$/, '').trim();
    val = val.replace(/^["']|["']$/g, '').trim();
    if (val && !val.includes('${')) out[m[1]] = val;
  }
  return out;
}

export function parseToolsets(raw: string): Set<string> | null {
  const cleaned = raw.trim().toLowerCase();
  if (!cleaned || cleaned === 'all' || cleaned === 'full' || cleaned === '*') return null;
  const out = new Set<string>();
  for (const part of cleaned.split(',').map((s) => s.trim()).filter(Boolean)) {
    if (part === 'all' || part === 'full' || part === '*') return null;
    if (PRESETS[part]) {
      for (const g of PRESETS[part]) out.add(g);
    } else if (VALID_GROUPS.has(part)) {
      out.add(part);
    }
  }
  return out.size > 0 ? out : null;
}

export function toolsetEnabled(cfg: AppConfig, group: ToolsetGroup): boolean {
  return cfg.toolsets === null || cfg.toolsets.has(group);
}

export function loadConfig(overrideRoot?: string): AppConfig {
  const rootDir = overrideRoot ?? resolveRootDir();
  const envFile = path.join(rootDir, '.env');
  const envFromFile = parseEnvFile(envFile);

  let apiToken = (process.env.AGILEFORGE_API_TOKEN || envFromFile.AGILEFORGE_API_TOKEN || '').trim();
  let viewToken = (process.env.AGILEFORGE_VIEW_TOKEN || envFromFile.AGILEFORGE_VIEW_TOKEN || '').trim();

  if (!apiToken || !viewToken) {
    if (!apiToken) apiToken = crypto.randomBytes(32).toString('hex');
    if (!viewToken) viewToken = crypto.randomBytes(32).toString('hex');
    if (!fs.existsSync(envFile) && !process.env.AGILEFORGE_DB_PATH) {
      const content = [
        `AGILEFORGE_API_TOKEN=${apiToken}`,
        `AGILEFORGE_VIEW_TOKEN=${viewToken}`,
        'AGILEFORGE_DB_PATH=data/agileforge.sqlite',
        'AGILEFORGE_HOST=127.0.0.1',
        'AGILEFORGE_PORT=4000',
        '',
      ].join('\n');
      fs.writeFileSync(envFile, content, { mode: 0o600 });
    }
  }

  const rawDb = (process.env.AGILEFORGE_DB_PATH || envFromFile.AGILEFORGE_DB_PATH || 'data/agileforge.sqlite').trim();
  const dbPath = path.isAbsolute(rawDb) ? rawDb : path.resolve(rootDir, rawDb);
  const host = (process.env.AGILEFORGE_HOST || envFromFile.AGILEFORGE_HOST || '127.0.0.1').trim();
  const port = Number(process.env.AGILEFORGE_PORT || envFromFile.AGILEFORGE_PORT || 4000);
  const rawTs = (process.env.AGILEFORGE_TOOLSETS || envFromFile.AGILEFORGE_TOOLSETS || 'all').trim();
  const toolsets = parseToolsets(rawTs);
  const minReviewSeconds = Math.max(0, Number(process.env.AGILEFORGE_MIN_REVIEW_SECONDS ?? 0));

  return {
    rootDir,
    dbPath,
    host,
    port: Number.isFinite(port) ? port : 4000,
    apiToken,
    viewToken,
    toolsets,
    toolsetsRaw: toolsets ? [...toolsets].sort().join(',') : 'all',
    minReviewSeconds,
  };
}
