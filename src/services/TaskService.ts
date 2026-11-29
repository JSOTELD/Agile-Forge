import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { AppConfig } from '../config/env.js';
import type { AgileDatabase } from '../db/database.js';
import {
  DomainError,
  FIBONACCI,
  PRIORITIES,
  STATUSES,
  type FileLease,
  type GitMeta,
  type HandoffContract,
  type Priority,
  type TaskPlan,
  type TaskStatus,
} from '../domain/types.js';
import type { EventBus } from './EventBus.js';
import type { RoleRegistry } from './RoleRegistry.js';

function jsonParse<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw) return fallback;
  try { return JSON.parse(raw) as T; } catch { return fallback; }
}

function nearestFib(n: unknown): number {
  const v = Number(n);
  if (!Number.isFinite(v) || v <= 0) return 3;
  let best = 3;
  let diff = Infinity;
  for (const f of FIBONACCI) {
    const d = Math.abs(f - v);
    if (d < diff) { diff = d; best = f; }
  }
  return best;
}

function normalizeLeasePath(p: string): string {
  return p.trim().replace(/\\/g, '/').replace(/\/+/g, '/').replace(/^\.\//, '');
}

function utcMs(sqlDate: unknown): number | null {
  if (typeof sqlDate !== 'string' || !sqlDate.trim()) return null;
  const iso = /[zZ]|[+-]\d\d:?\d\d$/.test(sqlDate) ? sqlDate : `${sqlDate.replace(' ', 'T')}Z`;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : t;
}

export class TaskService {
  constructor(
    private readonly adb: AgileDatabase,
    private readonly roles: RoleRegistry,
    private readonly bus: EventBus,
    private readonly cfg: AppConfig
  ) {}

  private get db() {
    return this.adb.db;
  }

  public getActiveProject(): { id: string; name: string; path: string; active: number } {
    const row = this.db.prepare('SELECT id, name, path, active FROM projects WHERE active = 1 LIMIT 1').get() as any;
    if (row) return row;
    const first = this.db.prepare('SELECT id, name, path, active FROM projects LIMIT 1').get() as any;
    return first || { id: 'default', name: 'AgileForge v4', path: '.', active: 1 };
  }

  public listProjects(): { projects: any[] } {
    const projects = this.db.prepare('SELECT id, name, path, active, created_at FROM projects ORDER BY id ASC').all();
    return { projects };
  }

  public switchProject(projectId: string): { project: any } {
    const id = projectId.trim();
    const row = this.db.prepare('SELECT id, name, path, active FROM projects WHERE id = ?').get(id) as any;
    if (!row) throw new DomainError(`El proyecto '${id}' no existe`, 404);
    this.adb.transaction(() => {
      this.db.prepare('UPDATE projects SET active = 0').run();
      this.db.prepare('UPDATE projects SET active = 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(id);
    });
    this.bus.emit('project_switched', { project_id: id });
    return { project: { ...row, active: 1 } };
  }

  private assertActiveProject(task: any, client: string): void {
    if (client === 'web') return;
    const activeId = this.getActiveProject().id;
    if ((task.project_id || 'default') !== activeId) {
      throw new DomainError(`La historia '${task.id}' pertenece al proyecto '${task.project_id}', no al activo '${activeId}'.`, 409);
    }
  }

  private hydrate(row: any) {
    return {
      id: row.id,
      project_id: row.project_id,
      title: row.title,
      story_points: Number(row.story_points ?? 2),
      assigned_to: row.assigned_to,
      priority: row.priority,
      status: row.status,
      user_story: row.user_story ?? '',
      dod: row.dod ?? '',
      description: row.description ?? '',
      skills: jsonParse<string[]>(row.skills_json, []),
      locked_by: row.locked_by || null,
      locked_at: row.locked_at || null,
      review_evidence: jsonParse<any>(row.review_evidence_json, null),
      depends_on: jsonParse<string[]>(row.depends_on_json, []),
      handoff: jsonParse<HandoffContract | null>(row.handoff_json, null),
      git_meta: jsonParse<GitMeta | null>(row.git_meta_json, null),
      plan: jsonParse<TaskPlan | null>(row.plan_json, null),
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
  }

  private nextTaskId(): string {
    const rows = this.db.prepare("SELECT id FROM tasks WHERE id LIKE 'US-%'").all() as { id: string }[];
    let max = 0;
    for (const r of rows) {
      const m = r.id.match(/^US-(\d+)$/);
      if (m) max = Math.max(max, Number(m[1]));
    }
    return `US-${String(max + 1).padStart(3, '0')}`;
  }

  public getOverview(projectId?: string) {
    const pid = projectId?.trim() || this.getActiveProject().id;
    const project = this.db.prepare('SELECT id, name, path, active FROM projects WHERE id = ?').get(pid) as any;
    if (!project) throw new DomainError(`El proyecto '${pid}' no existe`, 404);
    const sprint = this.db.prepare("SELECT * FROM sprints WHERE project_id = ? AND status = 'active' ORDER BY number DESC LIMIT 1").get(pid) as any;
    const tasks = this.listTasks({ project: pid, compact: true });
    const leases = this.listFileLeases(pid);
    const decisions = this.db.prepare('SELECT id, code, title, status, created_at FROM decisions WHERE project_id = ? ORDER BY created_at DESC LIMIT 10').all(pid);
    return { project, sprint: sprint || null, tasks, leases: leases.leases, decisions, counts: this.countsByStatus(tasks) };
  }

  private countsByStatus(tasks: any[]) {
    const out: Record<string, number> = { backlog: 0, en_progreso: 0, revision: 0, completada: 0 };
    for (const t of tasks) if (t.status in out) out[t.status]++;
    return out;
  }

  public listTasks(filters: { status?: string; role?: string; priority?: string; project?: string; compact?: boolean } = {}) {
    const pid = filters.project?.trim() || this.getActiveProject().id;
    const where: string[] = ['project_id = ?'];
    const params: any[] = [pid];
    if (filters.status && (STATUSES as readonly string[]).includes(filters.status)) {
      where.push('status = ?');
      params.push(filters.status);
    }
    if (filters.role) {
      where.push('assigned_to = ?');
      params.push(filters.role.trim());
    }
    if (filters.priority && (PRIORITIES as readonly string[]).includes(filters.priority)) {
      where.push('priority = ?');
      params.push(filters.priority);
    }
    const rows = this.db
      .prepare(
        `SELECT * FROM tasks WHERE ${where.join(' AND ')}
         ORDER BY CASE status WHEN 'en_progreso' THEN 0 WHEN 'revision' THEN 1 WHEN 'backlog' THEN 2 ELSE 3 END,
                  CASE priority WHEN 'critica' THEN 0 WHEN 'alta' THEN 1 WHEN 'media' THEN 2 ELSE 3 END,
                  created_at ASC`
      )
      .all(...params) as any[];
    return rows.map((r) => {
      const h = this.hydrate(r);
      if (filters.compact !== false) {
        return {
          id: h.id,
          title: h.title,
          status: h.status,
          assigned_to: h.assigned_to,
          priority: h.priority,
          story_points: h.story_points,
          locked_by: h.locked_by,
          depends_on: h.depends_on.length ? h.depends_on : undefined,
          has_handoff: h.handoff ? true : undefined,
          plan_status: h.plan?.status,
          updated_at: h.updated_at,
        };
      }
      return h;
    });
  }

  public getTask(id: string) {
    const row = this.db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as any;
    if (!row) throw new DomainError('Historia de usuario no encontrada', 404);
    const task = this.hydrate(row);
    const comments = this.db.prepare('SELECT * FROM comments WHERE task_id = ? ORDER BY created_at ASC').all(id);
    const events = this.db.prepare('SELECT * FROM task_events WHERE task_id = ? ORDER BY id ASC').all(id);
    return { ...task, comments, events };
  }

  public createTask(input: {
    title: string;
    assigned_to?: string;
    user_story?: string;
    dod?: string;
    description?: string;
    story_points?: number;
    priority?: Priority;
    depends_on?: string[];
    project_id?: string;
    client?: string;
  }) {
    const title = String(input.title || '').trim();
    if (title.length < 3 || title.length > 200) {
      throw new DomainError('El título debe tener entre 3 y 200 caracteres', 422);
    }
    const role = (input.assigned_to || 'project_manager').trim();
    if (!this.roles.exists(role)) {
      throw new DomainError(`El rol '${role}' no existe`, 422);
    }
    const pid = input.project_id?.trim() || this.getActiveProject().id;
    const priority: Priority = (PRIORITIES as readonly string[]).includes(input.priority || '') ? (input.priority as Priority) : 'media';
    const points = nearestFib(input.story_points ?? 2);
    const deps = Array.isArray(input.depends_on)
      ? [...new Set(input.depends_on.map((d) => String(d).trim()).filter(Boolean))]
      : [];

    const id = this.adb.transaction(() => {
      const nextId = this.nextTaskId();
      if (deps.includes(nextId)) throw new DomainError(`La historia '${nextId}' no puede depender de sí misma`, 422);
      this.db
        .prepare(
          `INSERT INTO tasks (id, project_id, title, story_points, assigned_to, priority, status, user_story, dod, description, depends_on_json)
           VALUES (?, ?, ?, ?, ?, ?, 'backlog', ?, ?, ?, ?)`
        )
        .run(
          nextId,
          pid,
          title,
          points,
          role,
          priority,
          (input.user_story || '').trim(),
          (input.dod || 'Criterios de aceptación verificados y pruebas en verde.').trim(),
          (input.description || '').trim(),
          deps.length ? JSON.stringify(deps) : null
        );
      this.db
        .prepare("INSERT INTO task_events (task_id, role_key, client, event_type, payload_json) VALUES (?, ?, ?, 'task_created', ?)")
        .run(nextId, role, input.client || 'mcp', JSON.stringify({ title, depends_on: deps }));
      return nextId;
    });

    const task = this.getTask(id);
    this.bus.emit('task_created', { project_id: pid, task_id: id, payload: { title, status: 'backlog' } });
    return task;
  }

  public batchCreate(items: Array<Parameters<TaskService['createTask']>[0]>, client = 'mcp') {
    if (!Array.isArray(items) || items.length < 1 || items.length > 30) {
      throw new DomainError('tasks debe contener entre 1 y 30 historias', 422);
    }
    const created: any[] = [];
    const idxMap: string[] = [];
    for (let i = 0; i < items.length; i++) {
      const item = { ...items[i], client };
      if (Array.isArray(item.depends_on)) {
        item.depends_on = item.depends_on.map((d) => {
          const m = String(d).trim().match(/^#(\d+)$/);
          if (!m) return String(d).trim();
          const ref = Number(m[1]);
          if (!idxMap[ref]) throw new DomainError(`Dependencia relativa '${d}' inválida en índice ${i}`, 422);
          return idxMap[ref];
        });
      }
      const t = this.createTask(item);
      idxMap[i] = t.id;
      created.push({ id: t.id, title: t.title, assigned_to: t.assigned_to, priority: t.priority, depends_on: t.depends_on });
    }
    return { count: created.length, tasks: created };
  }

  public getNextUnblockedTask(projectId?: string, role?: string) {
    const pid = projectId?.trim() || this.getActiveProject().id;
    const all = this.db.prepare('SELECT id, status FROM tasks WHERE project_id = ?').all(pid) as { id: string; status: string }[];
    const statusMap = new Map(all.map((r) => [r.id, r.status]));
    const params: any[] = [pid];
    let sql = "SELECT * FROM tasks WHERE project_id = ? AND status = 'backlog'";
    if (role?.trim()) {
      sql += ' AND assigned_to = ?';
      params.push(role.trim());
    }
    sql += " ORDER BY CASE priority WHEN 'critica' THEN 0 WHEN 'alta' THEN 1 WHEN 'media' THEN 2 ELSE 3 END, created_at ASC";
    const rows = this.db.prepare(sql).all(...params) as any[];

    let blocked_count = 0;
    let next: any = null;
    for (const r of rows) {
      const deps = jsonParse<string[]>(r.depends_on_json, []);
      const unmet = deps.filter((d) => statusMap.has(d) && statusMap.get(d) !== 'completada');
      if (unmet.length) {
        blocked_count++;
        continue;
      }
      if (!next) {
        next = this.hydrate(r);
      }
    }
    return { project_id: pid, role: role?.trim() || null, task: next, blocked_count };
  }

  public claimTask(id: string, roleKey: string, client = 'mcp') {
    const role = roleKey.trim();
    if (!this.roles.exists(role)) throw new DomainError(`El rol '${role}' no existe`, 422);
    if (client !== 'web' && !this.roles.has(role, 'can_claim_tasks')) {
      throw new DomainError(`El rol '${role}' no tiene la capacidad can_claim_tasks`, 403);
    }

    const res = this.adb.transaction(() => {
      const row = this.db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as any;
      if (!row) throw new DomainError('Historia de usuario no encontrada', 404);
      this.assertActiveProject(row, client);
      if (row.status === 'completada') throw new DomainError(`La historia ${id} ya está completada`, 409);

      const deps = jsonParse<string[]>(row.depends_on_json, []);
      if (client !== 'web' && deps.length) {
        const blocking: string[] = [];
        for (const depId of deps) {
          const dr = this.db.prepare('SELECT status FROM tasks WHERE id = ?').get(depId) as any;
          if (dr && dr.status !== 'completada') blocking.push(`${depId} (${dr.status})`);
        }
        if (blocking.length) {
          throw new DomainError(`La historia ${id} está bloqueada por dependencias sin completar: ${blocking.join(', ')}`, 409, { blockers: blocking });
        }
      }

      if (row.locked_by && row.locked_by !== role) {
        const lockedMs = utcMs(row.locked_at) ?? Date.now();
        if (Date.now() - lockedMs < 1_800_000) {
          throw new DomainError(`La historia está bloqueada por el rol: ${row.locked_by}`, 409);
        }
      }

      this.db
        .prepare("UPDATE tasks SET locked_by = ?, locked_at = CURRENT_TIMESTAMP, status = 'en_progreso', assigned_to = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?")
        .run(role, role, id);
      this.db
        .prepare("INSERT INTO task_events (task_id, role_key, client, event_type, payload_json) VALUES (?, ?, ?, 'claimed', ?)")
        .run(id, role, client, JSON.stringify({ role }));
      return { task_id: id, locked_by: role, status: 'en_progreso' };
    });

    this.bus.emit('task_claimed', { task_id: id, payload: res });
    return res;
  }

  public heartbeatTask(id: string, roleKey: string, client = 'mcp') {
    const role = roleKey.trim();
    if (!this.roles.exists(role)) throw new DomainError(`El rol '${role}' no existe`, 422);
    return this.adb.transaction(() => {
      const row = this.db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as any;
      if (!row) throw new DomainError('Historia de usuario no encontrada', 404);
      this.assertActiveProject(row, client);
      if (row.status !== 'en_progreso') throw new DomainError('Solo se renueva heartbeat de historias en_progreso', 409);
      if (row.locked_by && row.locked_by !== role) {
        const lockedMs = utcMs(row.locked_at) ?? Date.now();
        if (Date.now() - lockedMs < 1_800_000) throw new DomainError(`Bloqueada por ${row.locked_by}`, 409);
      }
      this.db.prepare('UPDATE tasks SET locked_by = ?, locked_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(role, id);
      const newExpiry = new Date(Date.now() + 3_600_000).toISOString().replace('T', ' ').slice(0, 19);
      const r = this.db.prepare('UPDATE file_leases SET expires_at = ? WHERE task_id = ? AND role_key = ?').run(newExpiry, id, role);
      return { task_id: id, locked_by: role, ttl_seconds: 1800, leases_renewed: Number(r.changes) };
    });
  }

  public handoffTask(id: string, input: {
    from_role: string;
    to_role?: string;
    completed: string;
    remaining: string;
    files_touched?: string[];
    contracts_changed?: string[];
    commands_verified?: string[];
    open_risks?: string[];
    client?: string;
  }) {
    const fromRole = input.from_role.trim();
    if (!this.roles.exists(fromRole)) throw new DomainError(`El rol origen '${fromRole}' no existe`, 422);
    const toRole = input.to_role?.trim() || null;
    if (toRole && !this.roles.exists(toRole)) throw new DomainError(`El rol destino '${toRole}' no existe`, 422);
    const client = input.client || 'mcp';

    const res = this.adb.transaction(() => {
      const row = this.db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as any;
      if (!row) throw new DomainError('Historia de usuario no encontrada', 404);
      this.assertActiveProject(row, client);
      if (row.locked_by && row.locked_by !== fromRole) {
        const lockedMs = utcMs(row.locked_at) ?? Date.now();
        if (Date.now() - lockedMs < 1_800_000) throw new DomainError(`Bloqueada por ${row.locked_by}`, 409);
      }
      const handoff: HandoffContract = {
        from_role: fromRole,
        to_role: toRole,
        completed: input.completed.trim(),
        remaining: input.remaining.trim(),
        files_touched: input.files_touched || [],
        contracts_changed: input.contracts_changed || [],
        commands_verified: input.commands_verified || [],
        open_risks: input.open_risks || [],
        handed_off_at: new Date().toISOString(),
      };
      const assigned = toRole || row.assigned_to;
      this.db
        .prepare('UPDATE tasks SET handoff_json = ?, assigned_to = ?, locked_by = NULL, locked_at = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
        .run(JSON.stringify(handoff), assigned, id);
      this.db.prepare('DELETE FROM file_leases WHERE task_id = ?').run(id);
      this.db
        .prepare("INSERT INTO task_events (task_id, role_key, client, event_type, payload_json) VALUES (?, ?, ?, 'task_handoff', ?)")
        .run(id, fromRole, client, JSON.stringify(handoff));
      return { task_id: id, assigned_to: assigned, handoff };
    });

    this.bus.emit('task_handoff', { task_id: id, payload: res });
    return res;
  }

  public submitPlan(id: string, input: { role_key: string; summary: string; steps?: string[]; files_to_touch?: string[]; risks?: string[]; client?: string }) {
    const role = input.role_key.trim();
    if (!this.roles.exists(role)) throw new DomainError(`El rol '${role}' no existe`, 422);
    if (input.summary.trim().length < 10) throw new DomainError('summary del plan debe tener al menos 10 caracteres', 422);
    const client = input.client || 'mcp';

    const res = this.adb.transaction(() => {
      const row = this.db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as any;
      if (!row) throw new DomainError('Historia de usuario no encontrada', 404);
      this.assertActiveProject(row, client);
      const plan: TaskPlan = {
        status: 'pending',
        submitted_by: role,
        submitted_at: new Date().toISOString(),
        summary: input.summary.trim(),
        steps: input.steps || [],
        files_to_touch: input.files_to_touch || [],
        risks: input.risks || [],
        reviewed_by: null,
        reviewed_at: null,
        review_notes: null,
      };
      this.db.prepare('UPDATE tasks SET plan_json = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(JSON.stringify(plan), id);
      this.db.prepare("INSERT INTO task_events (task_id, role_key, client, event_type, payload_json) VALUES (?, ?, ?, 'plan_submitted', ?)").run(id, role, client, JSON.stringify(plan));
      return { task_id: id, plan };
    });

    this.bus.emit('plan_submitted', { task_id: id, payload: res });
    return res;
  }

  public approvePlan(id: string, input: { decision: 'approve' | 'request_changes'; reviewer_role: string; notes?: string; client?: string }) {
    const reviewer = input.reviewer_role.trim();
    if (!this.roles.exists(reviewer)) throw new DomainError(`El rol revisor '${reviewer}' no existe`, 422);
    const client = input.client || 'mcp';

    const res = this.adb.transaction(() => {
      const row = this.db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as any;
      if (!row) throw new DomainError('Historia de usuario no encontrada', 404);
      this.assertActiveProject(row, client);
      const plan = jsonParse<TaskPlan | null>(row.plan_json, null);
      if (!plan) throw new DomainError(`La historia ${id} no tiene plan registrado`, 409);
      plan.status = input.decision === 'approve' ? 'approved' : 'changes_requested';
      plan.reviewed_by = reviewer;
      plan.reviewed_at = new Date().toISOString();
      plan.review_notes = input.notes?.trim() || null;
      this.db.prepare('UPDATE tasks SET plan_json = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(JSON.stringify(plan), id);
      return { task_id: id, plan };
    });

    this.bus.emit('plan_reviewed', { task_id: id, payload: res });
    return res;
  }

  public linkGit(id: string, input: GitMeta & { role_key?: string; client?: string }) {
    const client = input.client || 'mcp';
    const meta: GitMeta = {};
    for (const k of ['branch', 'worktree_path', 'commit_sha'] as const) {
      if (input[k]) {
        const v = String(input[k]).trim();
        if (v.includes('\0') || v.length > 250) throw new DomainError(`${k} inválido`, 422);
        meta[k] = v;
      }
    }
    for (const k of ['pr_url', 'issue_url'] as const) {
      if (input[k]) {
        const v = String(input[k]).trim();
        if (v.length > 500) throw new DomainError(`${k} supera 500 caracteres`, 422);
        let parsed: URL;
        try { parsed = new URL(v); } catch { throw new DomainError(`${k} no es una URL válida`, 422); }
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          throw new DomainError(`${k} solo admite esquemas http:// o https://`, 422);
        }
        meta[k] = v;
      }
    }
    if (input.issue_number !== undefined) {
      if (!Number.isInteger(input.issue_number) || input.issue_number <= 0) throw new DomainError('issue_number debe ser entero positivo', 422);
      meta.issue_number = input.issue_number;
    }
    if (Object.keys(meta).length === 0) throw new DomainError('Debes indicar al menos un campo git', 422);

    return this.adb.transaction(() => {
      const row = this.db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as any;
      if (!row) throw new DomainError('Historia de usuario no encontrada', 404);
      this.assertActiveProject(row, client);
      const merged: GitMeta = { ...jsonParse<GitMeta>(row.git_meta_json, {}), ...meta, updated_at: new Date().toISOString() };
      this.db.prepare('UPDATE tasks SET git_meta_json = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(JSON.stringify(merged), id);
      return { task_id: id, git_meta: merged };
    });
  }

  public listFileLeases(projectId?: string, taskId?: string): { project_id: string; count: number; leases: FileLease[] } {
    const pid = projectId?.trim() || this.getActiveProject().id;
    const nowSql = new Date().toISOString().replace('T', ' ').slice(0, 19);
    this.db.prepare('DELETE FROM file_leases WHERE expires_at <= ?').run(nowSql);
    const params: any[] = [pid];
    let sql = 'SELECT task_id, role_key, file_path, branch, worktree_path, expires_at FROM file_leases WHERE project_id = ?';
    if (taskId?.trim()) {
      sql += ' AND task_id = ?';
      params.push(taskId.trim());
    }
    sql += ' ORDER BY file_path ASC';
    const leases = this.db.prepare(sql).all(...params) as unknown as FileLease[];
    return { project_id: pid, count: leases.length, leases };
  }

  public reserveFiles(id: string, input: { role_key: string; files: string[]; ttl_minutes?: number; branch?: string; worktree_path?: string; client?: string }) {
    const role = input.role_key.trim();
    if (!this.roles.exists(role)) throw new DomainError(`El rol '${role}' no existe`, 422);
    const normalized = [...new Set(input.files.map(normalizeLeasePath).filter(Boolean))];
    if (!normalized.length) throw new DomainError('files debe contener al menos una ruta', 422);
    const ttl = Math.max(5, Math.min(240, Number(input.ttl_minutes ?? 60)));
    const client = input.client || 'mcp';

    const res = this.adb.transaction(() => {
      const row = this.db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as any;
      if (!row) throw new DomainError('Historia de usuario no encontrada', 404);
      this.assertActiveProject(row, client);
      const pid = row.project_id || 'default';
      const nowSql = new Date().toISOString().replace('T', ' ').slice(0, 19);
      const expSql = new Date(Date.now() + ttl * 60_000).toISOString().replace('T', ' ').slice(0, 19);
      this.db.prepare('DELETE FROM file_leases WHERE expires_at <= ?').run(nowSql);

      const conflicts: any[] = [];
      for (const fp of normalized) {
        const hit = this.db.prepare('SELECT file_path, task_id, role_key, expires_at FROM file_leases WHERE project_id = ? AND file_path = ? AND task_id != ?').get(pid, fp, id);
        if (hit) conflicts.push(hit);
      }
      if (conflicts.length) {
        throw new DomainError(`Conflicto de reserva de archivos: ${conflicts.map((c) => `${c.file_path} (${c.task_id}/${c.role_key})`).join(', ')}`, 409, { conflicts });
      }

      const upsert = this.db.prepare(
        `INSERT INTO file_leases (project_id, task_id, role_key, file_path, branch, worktree_path, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(project_id, file_path) DO UPDATE SET task_id = excluded.task_id, role_key = excluded.role_key,
           branch = COALESCE(excluded.branch, file_leases.branch), worktree_path = COALESCE(excluded.worktree_path, file_leases.worktree_path), expires_at = excluded.expires_at`
      );
      for (const fp of normalized) upsert.run(pid, id, role, fp, input.branch || null, input.worktree_path || null, expSql);
      return { task_id: id, role_key: role, reserved: normalized, expires_at: expSql };
    });

    this.bus.emit('leases_updated', { task_id: id, payload: res });
    return res;
  }

  public releaseFiles(id: string, files?: string[], client = 'mcp') {
    const res = this.adb.transaction(() => {
      const row = this.db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as any;
      if (!row) throw new DomainError('Historia de usuario no encontrada', 404);
      this.assertActiveProject(row, client);
      if (Array.isArray(files) && files.length) {
        let count = 0;
        const del = this.db.prepare('DELETE FROM file_leases WHERE task_id = ? AND file_path = ?');
        for (const f of files.map(normalizeLeasePath).filter(Boolean)) count += Number(del.run(id, f).changes);
        return { task_id: id, released: count };
      }
      const r = this.db.prepare('DELETE FROM file_leases WHERE task_id = ?').run(id);
      return { task_id: id, released: Number(r.changes) };
    });
    this.bus.emit('leases_updated', { task_id: id, payload: res });
    return res;
  }

  public submitForReview(id: string, input: {
    role_key: string;
    files_changed: string[];
    tests_run: string[];
    summary: string;
    verify_git?: boolean;
    usage?: { provider?: string; model: string; input_tokens?: number; output_tokens?: number; estimated_cost_usd?: number };
    client?: string;
  }) {
    const role = input.role_key.trim();
    const client = input.client || 'mcp';
    if (!this.roles.exists(role)) throw new DomainError(`El rol '${role}' no existe`, 422);
    if (client !== 'web' && !this.roles.has(role, 'can_submit_evidence')) throw new DomainError(`El rol '${role}' no puede entregar evidencia`, 403);
    if (!input.tests_run.length) throw new DomainError('tests_run no puede estar vacío', 422);
    if (input.summary.trim().length < 20) throw new DomainError('summary debe tener al menos 20 caracteres', 422);

    const res = this.adb.transaction(() => {
      const row = this.db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as any;
      if (!row) throw new DomainError('Historia de usuario no encontrada', 404);
      this.assertActiveProject(row, client);
      if (row.status !== 'en_progreso') throw new DomainError('Solo se entrega a revisión una historia en_progreso', 409);
      if (row.locked_by !== role) throw new DomainError(`Solo el rol con el lock ('${row.locked_by || 'ninguno'}') puede entregar`, 403);

      let git_verification: any = null;
      if (input.verify_git) {
        const proj = this.db.prepare('SELECT path FROM projects WHERE id = ?').get(row.project_id || 'default') as any;
        const ws = !proj?.path || proj.path === '.' ? this.cfg.rootDir : path.resolve(proj.path);
        const wsReal = fs.existsSync(ws) ? fs.realpathSync(ws) : ws;
        const wsNorm = wsReal.replace(/\\/g, '/').replace(/\/+$/, '') + '/';
        const missing: string[] = [];
        const outside: string[] = [];
        for (const fp of input.files_changed) {
          if (fp.includes('\0') || /(^|[\\/])\.\.([\\/]|$)/.test(fp)) {
            outside.push(fp);
            continue;
          }
          const cand = path.isAbsolute(fp) ? fp : path.resolve(wsReal, fp);
          const candNorm = cand.replace(/\\/g, '/');
          const inPrefix = process.platform === 'win32'
            ? candNorm.toLowerCase().startsWith(wsNorm.toLowerCase())
            : candNorm.startsWith(wsNorm);
          if (!inPrefix) { outside.push(fp); continue; }
          if (!fs.existsSync(cand)) { missing.push(fp); continue; }
          const real = fs.realpathSync(cand).replace(/\\/g, '/');
          const inside = process.platform === 'win32'
            ? real.toLowerCase().startsWith(wsNorm.toLowerCase())
            : real.startsWith(wsNorm);
          if (!inside) outside.push(fp);
        }
        git_verification = { checked: true, workspace: wsReal, missing_files: missing, outside_workspace: outside, all_exist: !missing.length && !outside.length };
      }

      const evidence = {
        files_changed: input.files_changed,
        tests_run: input.tests_run,
        summary: input.summary.trim(),
        git_verification,
        provenance: {
          watermark: 'AF4-' + crypto.createHash('sha256').update(`${id}|${role}|${Date.now()}`).digest('hex').slice(0, 12).toUpperCase(),
          certified_at: new Date().toISOString(),
        },
      };

      this.db.prepare("UPDATE tasks SET status = 'revision', review_evidence_json = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(JSON.stringify(evidence), id);
      this.db.prepare('DELETE FROM file_leases WHERE task_id = ?').run(id);
      this.db.prepare("INSERT INTO task_events (task_id, role_key, client, event_type, payload_json) VALUES (?, ?, ?, 'submitted_for_review', ?)").run(id, role, client, JSON.stringify(evidence));
      return { task_id: id, status: 'revision' as TaskStatus, git_verification };
    });

    if (input.usage) {
      this.reportUsage({ ...input.usage, role_key: role, task_id: id });
    }
    this.bus.emit('task_submitted', { task_id: id, payload: res });
    return res;
  }

  public reportUsage(input: { provider?: string; model: string; role_key?: string; task_id?: string; input_tokens?: number; output_tokens?: number; estimated_cost_usd?: number }) {
    const model = input.model.trim();
    if (!model) throw new DomainError('model es obligatorio', 422);
    const inT = Math.max(0, Math.floor(input.input_tokens ?? 0));
    const outT = Math.max(0, Math.floor(input.output_tokens ?? 0));
    const total = inT + outT;
    const cost = Math.max(0, Number(input.estimated_cost_usd ?? 0));
    const pid = this.getActiveProject().id;
    const sp = this.db.prepare("SELECT id FROM sprints WHERE project_id = ? AND status = 'active' LIMIT 1").get(pid) as any;
    const sprintId = sp?.id || 'default';
    const r = this.db
      .prepare('INSERT INTO ai_token_usage (agent_role, task_id, sprint_id, provider, model, input_tokens, output_tokens, total_tokens, estimated_cost_usd, context_source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(input.role_key || 'mcp_agent', input.task_id || null, sprintId, input.provider || 'external', model, inT, outT, total, cost, 'mcp');
    return { id: Number(r.lastInsertRowid), sprint_id: sprintId, task_id: input.task_id || null, model, total_tokens: total, estimated_cost_usd: cost };
  }

  public searchBoard(query: string, scope: 'all' | 'tasks' | 'memories' | 'decisions' = 'all', projectId?: string, limit = 15) {
    const q = query.trim();
    if (q.length < 2) throw new DomainError('query debe tener al menos 2 caracteres', 422);
    const pid = projectId?.trim() || this.getActiveProject().id;
    const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
    const results: any[] = [];
    const cap = Math.max(1, Math.min(50, limit));

    if (scope === 'all' || scope === 'tasks') {
      const rows = this.db
        .prepare("SELECT id, title, status, priority, assigned_to, user_story FROM tasks WHERE project_id = ? AND (id LIKE ? ESCAPE '\\' OR title LIKE ? ESCAPE '\\' OR user_story LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\') LIMIT ?")
        .all(pid, like, like, like, like, cap) as any[];
      for (const r of rows) results.push({ kind: 'task', id: r.id, title: r.title, snippet: (r.user_story || '').slice(0, 180), meta: { status: r.status, priority: r.priority, assigned_to: r.assigned_to } });
    }
    if (scope === 'all' || scope === 'memories') {
      const rows = this.db
        .prepare("SELECT id, title, node_type, role_id, content_text FROM agent_memories WHERE project_id = ? AND is_active = 1 AND (title LIKE ? ESCAPE '\\' OR content_text LIKE ? ESCAPE '\\') LIMIT ?")
        .all(pid, like, like, cap) as any[];
      for (const r of rows) results.push({ kind: 'memory', id: r.id, title: r.title, snippet: (r.content_text || '').slice(0, 180), meta: { node_type: r.node_type, role_id: r.role_id } });
    }
    if (scope === 'all' || scope === 'decisions') {
      const rows = this.db
        .prepare("SELECT id, code, title, decision, status FROM decisions WHERE project_id = ? AND (title LIKE ? ESCAPE '\\' OR decision LIKE ? ESCAPE '\\') LIMIT ?")
        .all(pid, like, like, cap) as any[];
      for (const r of rows) results.push({ kind: 'decision', id: r.id, title: r.title, snippet: (r.decision || '').slice(0, 180), meta: { code: r.code, status: r.status } });
    }
    return { project_id: pid, query: q, scope, count: results.length, results: results.slice(0, cap) };
  }

  public isHumanSignoffEnabled(projectId?: string): boolean {
    const pid = projectId?.trim() || this.getActiveProject().id;
    const row = this.db.prepare("SELECT value_json FROM settings WHERE key = 'human_signoff'").get() as any;
    if (!row) return true;
    const cfg = jsonParse<{ default?: boolean; projects?: Record<string, boolean> }>(row.value_json, {});
    if (cfg.projects && typeof cfg.projects[pid] === 'boolean') return cfg.projects[pid];
    return typeof cfg.default === 'boolean' ? cfg.default : true;
  }

  public setHumanSignoff(enabled: boolean, projectId?: string): { enabled: boolean; project_id: string } {
    const pid = projectId?.trim() || this.getActiveProject().id;
    const row = this.db.prepare("SELECT value_json FROM settings WHERE key = 'human_signoff'").get() as any;
    const cfg = jsonParse<{ default: boolean; projects: Record<string, boolean> }>(row?.value_json, { default: true, projects: {} });
    if (!cfg.projects) cfg.projects = {};
    cfg.projects[pid] = enabled;
    this.db
      .prepare("INSERT INTO settings (key, value_json, updated_at) VALUES ('human_signoff', ?, CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = CURRENT_TIMESTAMP")
      .run(JSON.stringify(cfg));
    this.bus.emit('settings_updated', { project_id: pid, payload: { human_signoff: enabled } });
    return { enabled, project_id: pid };
  }

  public updateTaskStatus(id: string, status: TaskStatus, note?: string, roleKey?: string, client = 'mcp') {
    if (!(STATUSES as readonly string[]).includes(status)) {
      throw new DomainError(`Estado inválido: '${status}'`, 422);
    }
    if (status === 'completada' && client !== 'web') {
      throw new DomainError('Solo el panel web (aprobación humana) o QA independiente puede completar una historia', 403);
    }
    if (status === 'revision' && client !== 'web') {
      throw new DomainError('Usa submit_for_review con evidencia para mover una historia a revisión', 409);
    }

    const res = this.adb.transaction(() => {
      const row = this.db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as any;
      if (!row) throw new DomainError('Historia de usuario no encontrada', 404);
      this.assertActiveProject(row, client);
      const ev = jsonParse<any>(row.review_evidence_json, null);
      if (row.status === 'revision' && ev?.qa_approved && client !== 'web') {
        throw new DomainError('Aprobada por QA: espera la firma humana en el panel web', 409);
      }
      if (client !== 'web' && row.locked_by && roleKey && row.locked_by !== roleKey) {
        const lockedMs = utcMs(row.locked_at) ?? Date.now();
        if (Date.now() - lockedMs < 1_800_000) throw new DomainError(`La historia está bloqueada por ${row.locked_by}`, 409);
      }

      const releaseLock = status === 'completada' || status === 'backlog';
      this.db
        .prepare(
          releaseLock
            ? 'UPDATE tasks SET status = ?, locked_by = NULL, locked_at = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
            : 'UPDATE tasks SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
        )
        .run(status, id);
      if (releaseLock) this.db.prepare('DELETE FROM file_leases WHERE task_id = ?').run(id);
      this.db
        .prepare("INSERT INTO task_events (task_id, role_key, client, event_type, payload_json) VALUES (?, ?, ?, 'status_change', ?)")
        .run(id, roleKey || null, client, JSON.stringify({ status, note: note || null }));
      if (note?.trim()) {
        this.db
          .prepare('INSERT INTO comments (id, task_id, author_role, author_name, avatar, content) VALUES (?, ?, ?, ?, ?, ?)')
          .run(`COM-${crypto.randomUUID().slice(0, 8)}`, id, roleKey || 'system', roleKey || 'AgileForge', '🤖', note.trim());
      }
      return { id, status };
    });

    this.bus.emit('task_status_changed', { task_id: id, payload: res });
    return res;
  }

  public addComment(taskId: string, input: { role?: string; content: string; name?: string; avatar?: string; client?: string }) {
    const content = String(input.content || '').trim();
    if (!content || content.length > 5000) throw new DomainError('El comentario debe tener entre 1 y 5000 caracteres', 422);
    const role = (input.role || 'project_manager').trim();
    if (!this.roles.exists(role)) throw new DomainError(`El rol '${role}' no existe`, 422);
    const client = input.client || 'mcp';

    const row = this.db.prepare('SELECT id, project_id FROM tasks WHERE id = ?').get(taskId) as any;
    if (!row) throw new DomainError('Historia de usuario no encontrada', 404);
    this.assertActiveProject(row, client);

    const cid = `COM-${crypto.randomUUID().slice(0, 8)}`;
    this.db
      .prepare('INSERT INTO comments (id, task_id, author_role, author_name, avatar, content) VALUES (?, ?, ?, ?, ?, ?)')
      .run(cid, taskId, role, input.name || role, input.avatar || '💬', content);
    this.db
      .prepare("INSERT INTO task_events (task_id, role_key, client, event_type, payload_json) VALUES (?, ?, ?, 'comment_added', ?)")
      .run(taskId, role, client, JSON.stringify({ comment_id: cid }));
    this.bus.emit('comment_added', { task_id: taskId, payload: { comment_id: cid, role } });
    return { comment_id: cid, task_id: taskId };
  }

  public reviewTask(id: string, input: {
    decision: 'approve' | 'request_changes';
    checklist: string[];
    reviewer_role: string;
    verification?: { commands_run: string[]; notes: string };
    client?: string;
  }) {
    const reviewer = input.reviewer_role.trim();
    const client = input.client || 'mcp';
    if (!this.roles.exists(reviewer)) throw new DomainError(`El rol revisor '${reviewer}' no existe`, 422);
    if (!this.roles.has(reviewer, 'can_review_tasks')) {
      throw new DomainError(`El rol '${reviewer}' no tiene la capacidad can_review_tasks`, 403);
    }
    if (input.decision === 'approve') {
      const v = input.verification;
      if (!v || !Array.isArray(v.commands_run) || !v.commands_run.length || (v.notes || '').trim().length < 20) {
        throw new DomainError('approve requiere verification.commands_run (no vacío) y verification.notes (>= 20 chars)', 422);
      }
    }

    const res = this.adb.transaction(() => {
      const row = this.db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as any;
      if (!row) throw new DomainError('Historia de usuario no encontrada', 404);
      this.assertActiveProject(row, client);
      if (row.status !== 'revision') throw new DomainError(`La historia debe estar en 'revision' (actual: ${row.status})`, 409);
      if (row.locked_by === reviewer) throw new DomainError('Revisión independiente: el revisor no puede aprobar su propia historia', 403);

      const ev = jsonParse<any>(row.review_evidence_json, {}) || {};
      if (input.decision === 'approve' && ev.qa_approved) {
        throw new DomainError('La historia ya fue aprobada por QA', 409);
      }

      if (input.decision === 'request_changes') {
        delete ev.qa_approved;
        ev.last_review = { decision: 'request_changes', reviewer, checklist: input.checklist, at: new Date().toISOString() };
        this.db
          .prepare("UPDATE tasks SET status = 'en_progreso', review_evidence_json = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?")
          .run(JSON.stringify(ev), id);
        this.db
          .prepare("INSERT INTO task_events (task_id, role_key, client, event_type, payload_json) VALUES (?, ?, ?, 'review_changes_requested', ?)")
          .run(id, reviewer, client, JSON.stringify({ checklist: input.checklist }));
        return { task_id: id, status: 'en_progreso' as TaskStatus, qa_approved: false };
      }

      const signoff = this.isHumanSignoffEnabled(row.project_id);
      ev.qa_approved = true;
      ev.qa_review = { reviewer, checklist: input.checklist, verification: input.verification, approved_at: new Date().toISOString() };
      const finalStatus: TaskStatus = signoff ? 'revision' : 'completada';
      this.db
        .prepare(
          finalStatus === 'completada'
            ? 'UPDATE tasks SET status = ?, locked_by = NULL, locked_at = NULL, review_evidence_json = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
            : 'UPDATE tasks SET status = ?, review_evidence_json = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
        )
        .run(finalStatus, JSON.stringify(ev), id);
      if (finalStatus === 'completada') {
        this.db.prepare('DELETE FROM file_leases WHERE task_id = ?').run(id);
      }
      this.db
        .prepare("INSERT INTO task_events (task_id, role_key, client, event_type, payload_json) VALUES (?, ?, ?, 'review_approved', ?)")
        .run(id, reviewer, client, JSON.stringify({ final_status: finalStatus, signoff }));
      return { task_id: id, status: finalStatus, qa_approved: true, waiting_human_signoff: signoff };
    });

    this.bus.emit('task_reviewed', { task_id: id, payload: res });
    return res;
  }

  public createProject(name: string, folderPath: string) {
    const n = name.trim();
    const p = folderPath.trim() || '.';
    if (n.length < 2 || n.length > 100) throw new DomainError('El nombre del proyecto debe tener entre 2 y 100 caracteres', 422);
    const id = n.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40) || `proj_${Date.now()}`;
    const exists = this.db.prepare('SELECT 1 FROM projects WHERE id = ? OR lower(name) = lower(?)').get(id, n);
    if (exists) throw new DomainError(`Ya existe un proyecto con nombre o id '${n}'`, 409);
    this.db.prepare('INSERT INTO projects (id, name, path, active) VALUES (?, ?, ?, 0)').run(id, n, p);
    return { project: { id, name: n, path: p, active: 0 } };
  }
}
