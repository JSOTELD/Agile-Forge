import fs from 'node:fs';
import path from 'node:path';
import type { StandardDetail, StandardSummary } from '../domain/types.js';

export function parseFrontmatterFile(filePath: string): { meta: Record<string, unknown>; body: string } {
  const raw = fs.readFileSync(filePath, 'utf8');
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) return { meta: {}, body: raw.trim() };

  const meta: Record<string, unknown> = {};
  let listKey: string | null = null;
  for (const line of m[1].split(/\r?\n/)) {
    const trim = line.trim();
    if (!trim || trim.startsWith('#')) continue;
    const item = line.match(/^\s+-\s*(.*)$/);
    if (item && listKey) {
      const arr = (meta[listKey] as string[]) || [];
      arr.push(item[1].trim().replace(/^["']|["']$/g, ''));
      meta[listKey] = arr;
      continue;
    }
    const kv = line.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(.*)$/);
    if (!kv) continue;
    const [, key, restRaw] = kv;
    const rest = restRaw.trim();
    if (rest === '') {
      meta[key] = [];
      listKey = key;
    } else if (rest.startsWith('[') && rest.endsWith(']')) {
      listKey = null;
      const inner = rest.slice(1, -1).trim();
      meta[key] = inner ? inner.split(',').map((v) => v.trim().replace(/^["']|["']$/g, '')).filter(Boolean) : [];
    } else {
      listKey = null;
      meta[key] = rest.replace(/^["']|["']$/g, '');
    }
  }
  return { meta, body: m[2].trim() };
}

export class StandardsCatalog {
  private readonly dir: string;

  constructor(rootDir: string) {
    this.dir = path.join(rootDir, 'standards');
  }

  public exists(id: string): boolean {
    if (!/^[a-z0-9][a-z0-9_-]{1,63}$/.test(id)) return false;
    return fs.existsSync(path.join(this.dir, `${id}.md`));
  }

  public list(role?: string, query?: string): StandardSummary[] {
    if (!fs.existsSync(this.dir)) return [];
    const files = fs.readdirSync(this.dir).filter((f) => f.endsWith('.md')).sort();
    const roleLow = role?.trim().toLowerCase() || '';
    const qLow = query?.trim().toLowerCase() || '';
    const out: StandardSummary[] = [];

    for (const f of files) {
      const { meta, body } = parseFrontmatterFile(path.join(this.dir, f));
      const id = String(meta.id || path.basename(f, '.md'));
      const roles = Array.isArray(meta.roles) ? meta.roles.map(String) : [];
      const frameworks = Array.isArray(meta.frameworks) ? meta.frameworks.map(String) : [];
      if (roleLow && !roles.some((r) => r.toLowerCase() === roleLow)) continue;
      if (qLow) {
        const hay = `${id} ${meta.title || ''} ${frameworks.join(' ')} ${meta.when_to_use || ''} ${body}`.toLowerCase();
        if (!hay.includes(qLow)) continue;
      }
      out.push({
        id,
        title: String(meta.title || id),
        frameworks,
        roles,
        when_to_use: String(meta.when_to_use || ''),
        when_not_to_use: String(meta.when_not_to_use || ''),
      });
    }
    return out;
  }

  public get(id: string): StandardDetail | null {
    const clean = id.trim();
    if (!this.exists(clean)) return null;
    const { meta, body } = parseFrontmatterFile(path.join(this.dir, `${clean}.md`));
    return {
      id: String(meta.id || clean),
      title: String(meta.title || clean),
      frameworks: Array.isArray(meta.frameworks) ? meta.frameworks.map(String) : [],
      roles: Array.isArray(meta.roles) ? meta.roles.map(String) : [],
      when_to_use: String(meta.when_to_use || ''),
      when_not_to_use: String(meta.when_not_to_use || ''),
      content: body,
    };
  }
}
