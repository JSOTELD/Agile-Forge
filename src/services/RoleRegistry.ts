import fs from 'node:fs';
import path from 'node:path';
import type { AgileDatabase } from '../db/database.js';
import { CAPABILITIES, type Capability } from '../domain/types.js';
import { parseFrontmatterFile, type StandardsCatalog } from './StandardsCatalog.js';

export interface RoleDefinition {
  id: string;
  name: string;
  alias: string;
  avatar: string;
  description: string;
  specialty: string;
  pack: string;
  capabilities: Capability[];
  skills: string[];
  standards: string[];
}

const CAP_SET = new Set<string>(CAPABILITIES);

export class RoleRegistry {
  private readonly roles = new Map<string, RoleDefinition>();
  public readonly errors: { file: string; errors: string[] }[] = [];

  constructor(rootDir: string, standards: StandardsCatalog) {
    const packsDir = path.join(rootDir, 'packs');
    for (const pack of ['core', 'software']) {
      const dir = path.join(packsDir, pack);
      if (!fs.existsSync(dir)) continue;
      for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.md')).sort()) {
        const full = path.join(dir, file);
        const { meta } = parseFrontmatterFile(full);
        const errs: string[] = [];
        const id = String(meta.id || '');
        if (!/^[a-z][a-z0-9_]{1,47}$/.test(id)) errs.push(`id inválido en ${file}`);
        const caps = Array.isArray(meta.capabilities) ? meta.capabilities.map(String) : [];
        for (const c of caps) if (!CAP_SET.has(c)) errs.push(`capacidad desconocida: ${c}`);
        const stds = Array.isArray(meta.standards) ? meta.standards.map(String) : [];
        for (const s of stds) if (!standards.exists(s)) errs.push(`estándar inexistente: ${s}`);
        if (errs.length) {
          this.errors.push({ file: `${pack}/${file}`, errors: errs });
          continue;
        }
        this.roles.set(id, {
          id,
          name: String(meta.name || id),
          alias: String(meta.alias || id),
          avatar: String(meta.avatar || '🤖'),
          description: String(meta.description || ''),
          specialty: String(meta.specialty || ''),
          pack,
          capabilities: caps as Capability[],
          skills: Array.isArray(meta.skills) ? meta.skills.map(String) : [],
          standards: stds,
        });
      }
    }
  }

  public all(): RoleDefinition[] {
    return [...this.roles.values()];
  }

  public get(id: string): RoleDefinition | undefined {
    return this.roles.get(id);
  }

  public exists(id: string): boolean {
    return this.roles.has(id);
  }

  public has(id: string, cap: Capability): boolean {
    return this.roles.get(id)?.capabilities.includes(cap) ?? false;
  }

  public seedToDatabase(adb: AgileDatabase): void {
    const stmt = adb.db.prepare(
      `INSERT INTO roles (id, name, alias, avatar, description, specialty, assigned_skills_json)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET name = excluded.name, alias = excluded.alias, avatar = excluded.avatar,
         description = excluded.description, specialty = excluded.specialty`
    );
    for (const r of this.roles.values()) {
      stmt.run(r.id, r.name, r.alias, r.avatar, r.description, r.specialty, JSON.stringify(r.skills));
    }
  }
}
