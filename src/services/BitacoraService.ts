import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { AppConfig } from '../config/env.js';
import type { BoardExtrasService } from './BoardExtrasService.js';
import type { RoleRegistry } from './RoleRegistry.js';
import type { TaskService } from './TaskService.js';

function sanitize(text: unknown): string {
  return String(text ?? '')
    .replace(/<script[\s\S]*?<\/script>/gi, '[script-removed]')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/\[\[/g, '[ [')
    .replace(/\]\]/g, '] ]')
    .trim();
}

function sha256(s: string): string {
  return crypto.createHash('sha256').update(s, 'utf8').digest('hex');
}

export interface BitacoraResult {
  vault_dir: string;
  dry_run: boolean;
  written: number;
  skipped_edited: number;
  removed: number;
  files: string[];
}

export class BitacoraService {
  constructor(
    private readonly cfg: AppConfig,
    private readonly tasks: TaskService,
    private readonly extras: BoardExtrasService,
    private readonly roles: RoleRegistry
  ) {}

  public defaultVaultDir(): string {
    return path.join(this.cfg.rootDir, '.agileforge', 'vault');
  }

  public getGraphHealth() {
    const vaultDir = this.defaultVaultDir();
    const manifestPath = path.join(vaultDir, '.agileforge-bitacora.json');
    let notesCount = 0;
    let lastSync: string | null = null;
    if (fs.existsSync(manifestPath)) {
      try {
        const m = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
        notesCount = Object.keys(m.files || {}).length;
        lastSync = m.updated_at || null;
      } catch { /* ignore */ }
    }
    return {
      vault_exists: fs.existsSync(vaultDir),
      vault_dir: vaultDir,
      notes_count: notesCount,
      last_sync: lastSync,
    };
  }

  public sync(opts: { outDir?: string; dryRun?: boolean; projectId?: string } = {}): BitacoraResult {
    const vaultDir = opts.outDir ? path.resolve(opts.outDir) : this.defaultVaultDir();
    const dryRun = Boolean(opts.dryRun);
    const overview = this.tasks.getOverview(opts.projectId);
    const allTasks = this.tasks.listTasks({ project: overview.project.id, compact: false }) as any[];
    const decisions = this.extras.listDecisions(overview.project.id, 100).decisions as any[];
    const memories = this.extras.listMemories({ project: overview.project.id, limit: 100 }).memories as any[];
    const meetings = this.extras.listMeetings(overview.project.id, 50, false).meetings as any[];

    const desired = new Map<string, string>();
    const indexLines: string[] = [
      `# ${sanitize(overview.project.name)} — Bitácora AgileForge v4`,
      '',
      `- **Sprint activo:** ${sanitize(overview.sprint?.name || 'Ninguno')}`,
      `- **Historias:** ${allTasks.length} · **ADRs:** ${decisions.length} · **Memorias:** ${memories.length} · **Reuniones:** ${meetings.length}`,
      '',
      '## Historias',
      ...allTasks.map((t) => `- [[bitacora/historias/${t.id}|${t.id}]] — ${sanitize(t.title)} (\`${t.status}\`, \`${t.assigned_to}\`)`),
      '',
      '## Decisiones (ADR)',
      ...decisions.map((d) => `- [[bitacora/decisiones/${d.id}|${d.code || d.id}]] — ${sanitize(d.title)}`),
      '',
      '## Roles',
      ...this.roles.all().map((r) => `- [[bitacora/roles/${r.id}|${r.name}]] (${r.standards.join(', ')})`),
      '',
    ];
    desired.set('Inicio.md', indexLines.join('\n'));

    for (const t of allTasks) {
      const deps = Array.isArray(t.depends_on) && t.depends_on.length
        ? t.depends_on.map((d: string) => `[[bitacora/historias/${d}|${d}]]`).join(', ')
        : 'Ninguna';
      desired.set(
        `bitacora/historias/${t.id}.md`,
        [
          `# ${t.id} — ${sanitize(t.title)}`,
          '',
          `- **Estado:** \`${t.status}\` · **Prioridad:** \`${t.priority}\` · **Puntos:** ${t.story_points}`,
          `- **Rol:** [[bitacora/roles/${t.assigned_to}|${t.assigned_to}]]`,
          `- **Dependencias:** ${deps}`,
          '',
          '## Historia de Usuario',
          sanitize(t.user_story || 'Sin descripción'),
          '',
          '## Definition of Done',
          sanitize(t.dod || ''),
          '',
        ].join('\n')
      );
    }

    for (const d of decisions) {
      desired.set(
        `bitacora/decisiones/${d.id}.md`,
        [
          `# ${d.code || d.id} — ${sanitize(d.title)}`,
          '',
          `- **Estado:** \`${d.status}\``,
          '',
          '## Contexto',
          sanitize(d.context),
          '',
          '## Decisión',
          sanitize(d.decision),
          '',
          '## Consecuencias',
          sanitize(d.consequences || 'N/A'),
          '',
        ].join('\n')
      );
    }

    for (const m of memories) {
      desired.set(
        `bitacora/memorias/${m.id}.md`,
        [
          `# ${m.id} — ${sanitize(m.title)}`,
          '',
          `- **Tipo:** \`${m.node_type}\` · **Rol:** \`${m.role_id}\` · **Importancia:** ${m.importance_score}/10`,
          '',
          sanitize(m.content_text),
          '',
        ].join('\n')
      );
    }

    for (const r of this.roles.all()) {
      desired.set(
        `bitacora/roles/${r.id}.md`,
        [
          `# ${r.avatar} ${sanitize(r.name)} (\`${r.id}\`)`,
          '',
          `- **Pack:** \`${r.pack}\` · **Especialidad:** ${sanitize(r.specialty)}`,
          `- **Capacidades:** ${r.capabilities.join(', ') || 'solo lectura'}`,
          `- **Estándares:** ${r.standards.join(', ') || 'ninguno'}`,
          '',
        ].join('\n')
      );
    }

    const manifestPath = path.join(vaultDir, '.agileforge-bitacora.json');
    let oldManifest: { files?: Record<string, string> } = {};
    if (fs.existsSync(manifestPath)) {
      try { oldManifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')); } catch { oldManifest = {}; }
    }
    const prevHashes = oldManifest.files || {};
    const nextHashes: Record<string, string> = {};
    let written = 0;
    let skipped_edited = 0;
    let removed = 0;

    for (const [rel, content] of desired.entries()) {
      const full = path.join(vaultDir, rel);
      const newHash = sha256(content);
      if (fs.existsSync(full)) {
        const curHash = sha256(fs.readFileSync(full, 'utf8'));
        if (prevHashes[rel] && curHash !== prevHashes[rel]) {
          // Nota editada manualmente por humano: respetar y no sobrescribir
          skipped_edited++;
          nextHashes[rel] = prevHashes[rel];
          continue;
        }
        if (curHash === newHash) {
          nextHashes[rel] = newHash;
          continue;
        }
      }
      if (!dryRun) {
        fs.mkdirSync(path.dirname(full), { recursive: true });
        fs.writeFileSync(full, content, 'utf8');
      }
      written++;
      nextHashes[rel] = newHash;
    }

    for (const oldRel of Object.keys(prevHashes)) {
      if (!desired.has(oldRel)) {
        const full = path.join(vaultDir, oldRel);
        if (fs.existsSync(full)) {
          const curHash = sha256(fs.readFileSync(full, 'utf8'));
          if (curHash === prevHashes[oldRel]) {
            if (!dryRun) fs.unlinkSync(full);
            removed++;
          }
        }
      }
    }

    if (!dryRun) {
      fs.mkdirSync(vaultDir, { recursive: true });
      fs.writeFileSync(manifestPath, JSON.stringify({ updated_at: new Date().toISOString(), files: nextHashes }, null, 2), 'utf8');
    }

    return { vault_dir: vaultDir, dry_run: dryRun, written, skipped_edited, removed, files: [...desired.keys()] };
  }
}
