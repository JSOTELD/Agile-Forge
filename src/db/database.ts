import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export class AgileDatabase {
  public readonly db: DatabaseSync;
  private txDepth = 0;

  constructor(public readonly dbPath: string) {
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA synchronous = NORMAL;');
    this.db.exec('PRAGMA busy_timeout = 15000;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.ensureSchema();
    this.ensureDefaults();
  }

  public transaction<T>(fn: () => T): T {
    if (this.txDepth > 0) return fn();
    this.db.exec('BEGIN IMMEDIATE');
    this.txDepth++;
    try {
      const res = fn();
      this.db.exec('COMMIT');
      this.txDepth--;
      return res;
    } catch (err) {
      this.txDepth--;
      try { this.db.exec('ROLLBACK'); } catch { /* ignore */ }
      throw err;
    }
  }

  public close(): void {
    this.db.close();
  }

  private addColumnIfMissing(table: string, col: string, def: string): void {
    const cols = this.db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
    if (!cols.some((c) => c.name === col)) {
      this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
    }
  }

  private ensureSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        path TEXT NOT NULL,
        active INTEGER NOT NULL DEFAULT 1,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS sprints (
        id TEXT PRIMARY KEY,
        project_id TEXT DEFAULT 'default',
        number INTEGER NOT NULL DEFAULT 1,
        name TEXT NOT NULL,
        goal TEXT,
        days_remaining INTEGER DEFAULT 14,
        velocity_points INTEGER DEFAULT 0,
        status TEXT DEFAULT 'active',
        ends_at DATETIME,
        budget_usd REAL DEFAULT 0.0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS roles (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        alias TEXT,
        avatar TEXT,
        ai_provider TEXT DEFAULT 'anthropic',
        ai_model TEXT,
        description TEXT,
        specialty TEXT,
        assigned_skills_json TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS tasks (
        id TEXT PRIMARY KEY,
        project_id TEXT DEFAULT 'default',
        title TEXT NOT NULL,
        story_points INTEGER DEFAULT 2,
        assigned_to TEXT NOT NULL,
        ai_provider TEXT,
        ai_model TEXT,
        priority TEXT DEFAULT 'media',
        status TEXT NOT NULL DEFAULT 'backlog',
        user_story TEXT,
        dod TEXT,
        description TEXT,
        skills_json TEXT,
        prompt_template TEXT,
        locked_by TEXT,
        locked_at DATETIME,
        review_evidence_json TEXT,
        depends_on_json TEXT,
        handoff_json TEXT,
        git_meta_json TEXT,
        plan_json TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS task_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        task_id TEXT NOT NULL,
        role_key TEXT,
        client TEXT DEFAULT 'v4',
        event_type TEXT NOT NULL,
        payload_json TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS comments (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL,
        author_role TEXT,
        author_name TEXT,
        avatar TEXT,
        content TEXT NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS decisions (
        id TEXT PRIMARY KEY,
        project_id TEXT DEFAULT 'default',
        code TEXT,
        title TEXT NOT NULL,
        context TEXT,
        decision TEXT,
        consequences TEXT,
        status TEXT DEFAULT 'accepted',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS agent_memories (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL DEFAULT 'default',
        role_id TEXT NOT NULL,
        node_type TEXT NOT NULL DEFAULT 'progress',
        title TEXT NOT NULL,
        content_text TEXT NOT NULL,
        importance_score INTEGER NOT NULL DEFAULT 5,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS ai_token_usage (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        agent_role TEXT NOT NULL,
        task_id TEXT,
        sprint_id TEXT DEFAULT 'default',
        provider TEXT NOT NULL,
        model TEXT NOT NULL,
        input_tokens INTEGER DEFAULT 0,
        output_tokens INTEGER DEFAULT 0,
        total_tokens INTEGER DEFAULT 0,
        estimated_cost_usd REAL DEFAULT 0.0,
        context_source TEXT DEFAULT 'mcp',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS file_leases (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        project_id TEXT NOT NULL DEFAULT 'default',
        task_id TEXT NOT NULL,
        role_key TEXT NOT NULL,
        file_path TEXT NOT NULL,
        branch TEXT,
        worktree_path TEXT,
        expires_at DATETIME NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(project_id, file_path)
      );
      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS meetings (
        id TEXT PRIMARY KEY,
        project_id TEXT DEFAULT 'default',
        title TEXT NOT NULL,
        type TEXT DEFAULT 'daily',
        participants_json TEXT,
        summary TEXT,
        resolution TEXT,
        closed_at DATETIME,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS meeting_turns (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        meeting_id TEXT NOT NULL,
        turn_index INTEGER NOT NULL DEFAULT 0,
        role_id TEXT NOT NULL,
        name TEXT,
        avatar TEXT,
        statement TEXT NOT NULL,
        ai_model TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS chat_messages (
        id TEXT PRIMARY KEY,
        project_id TEXT DEFAULT 'default',
        sender_role TEXT NOT NULL,
        sender_name TEXT,
        avatar TEXT,
        text TEXT NOT NULL,
        ai_provider TEXT,
        ai_model TEXT,
        meta_json TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_tasks_project_status ON tasks(project_id, status);
      CREATE INDEX IF NOT EXISTS idx_file_leases_task ON file_leases(task_id);
      CREATE INDEX IF NOT EXISTS idx_file_leases_expires ON file_leases(expires_at);
      CREATE INDEX IF NOT EXISTS idx_memories_lookup ON agent_memories(project_id, role_id, is_active);
      CREATE INDEX IF NOT EXISTS idx_meetings_project ON meetings(project_id);
      CREATE INDEX IF NOT EXISTS idx_meeting_turns_meeting ON meeting_turns(meeting_id);
      CREATE INDEX IF NOT EXISTS idx_decisions_project ON decisions(project_id);
      CREATE INDEX IF NOT EXISTS idx_comments_task ON comments(task_id);
    `);

    // Compatibilidad aditiva con bases traídas de v3
    this.addColumnIfMissing('tasks', 'depends_on_json', 'TEXT');
    this.addColumnIfMissing('tasks', 'handoff_json', 'TEXT');
    this.addColumnIfMissing('tasks', 'git_meta_json', 'TEXT');
    this.addColumnIfMissing('tasks', 'plan_json', 'TEXT');
  }

  private ensureDefaults(): void {
    const pCount = (this.db.prepare('SELECT COUNT(*) as c FROM projects').get() as { c: number }).c;
    if (pCount === 0) {
      this.db.prepare("INSERT INTO projects (id, name, path, active) VALUES ('default', 'AgileForge v4', '.', 1)").run();
    }
    const sCount = (this.db.prepare('SELECT COUNT(*) as c FROM sprints').get() as { c: number }).c;
    if (sCount === 0) {
      this.db.prepare("INSERT INTO sprints (id, project_id, number, name, goal, days_remaining, status) VALUES ('SPR-001', 'default', 1, 'Sprint 1 — v4.0 Foundation', 'Motor unificado TypeScript + SSE + MCP in-process', 14, 'active')").run();
    }
  }
}
