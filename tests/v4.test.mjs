import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../dist/config/env.js';
import { AgileDatabase } from '../dist/db/database.js';
import { startUnifiedHttpServer } from '../dist/http/server.js';
import { BitacoraService } from '../dist/services/BitacoraService.js';
import { BoardExtrasService } from '../dist/services/BoardExtrasService.js';
import { DirectorService } from '../dist/services/DirectorService.js';
import { EventBus } from '../dist/services/EventBus.js';
import { LlmService } from '../dist/services/LlmService.js';
import { RoleRegistry } from '../dist/services/RoleRegistry.js';
import { StandardsCatalog } from '../dist/services/StandardsCatalog.js';
import { TaskService } from '../dist/services/TaskService.js';

function makeTempEnv() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agileforge-v4-test-'));
  const dbPath = path.join(dir, 'test.sqlite');
  const cfg = loadConfig();
  cfg.dbPath = dbPath;
  cfg.port = 0;
  cfg.apiToken = 'v4-test-api-token-123456';
  cfg.viewToken = 'v4-test-view-token-123456';
  const adb = new AgileDatabase(dbPath);
  const standards = new StandardsCatalog(cfg.rootDir);
  const roles = new RoleRegistry(cfg.rootDir, standards);
  roles.seedToDatabase(adb);
  const bus = new EventBus();
  const tasks = new TaskService(adb, roles, bus, cfg);
  const extras = new BoardExtrasService(adb, tasks, roles, bus);
  const bitacora = new BitacoraService(cfg, tasks, extras, roles);
  const llm = new LlmService(tasks);
  const director = new DirectorService(adb, tasks, extras, roles, standards, llm, bus);
  return { dir, cfg, adb, standards, roles, bus, tasks, extras, bitacora, llm, director };
}

test('v4 núcleo: 14 roles válidos, 11 estándares ISO y validación referencial', () => {
  const env = makeTempEnv();
  try {
    assert.equal(env.roles.errors.length, 0, JSON.stringify(env.roles.errors));
    assert.equal(env.roles.all().length, 14);
    assert.equal(env.standards.list().length, 11);
    assert.ok(env.standards.get('sec-iso27001-owasp-ssdf')?.content.includes('OWASP'));
  } finally {
    env.adb.close();
    fs.rmSync(env.dir, { recursive: true, force: true });
  }
});

test('v4 motor Scrum: dependencias, file leases, Plan Gate, handoff, link_git y verify_git anti-traversal', () => {
  const env = makeTempEnv();
  try {
    const batch = env.tasks.batchCreate([
      { title: 'Base SQLite v4', assigned_to: 'backend_architect', priority: 'alta', story_points: 2 },
      { title: 'Endpoint dependiente v4', assigned_to: 'backend_architect', priority: 'critica', story_points: 3, depends_on: ['#0'] },
    ]);
    assert.equal(batch.count, 2);
    const [t0, t1] = batch.tasks;

    assert.throws(() => env.tasks.claimTask(t1.id, 'backend_architect'), /bloqueada por dependencias/);
    const next = env.tasks.getNextUnblockedTask(undefined, 'backend_architect');
    assert.equal(next.task.id, t0.id);
    assert.equal(next.blocked_count, 1);

    const plan = env.tasks.submitPlan(t0.id, { role_key: 'backend_architect', summary: 'Implementar migración y pruebas en SQLite temporal' });
    assert.equal(plan.plan.status, 'pending');
    const approved = env.tasks.approvePlan(t0.id, { decision: 'approve', reviewer_role: 'lead_architect' });
    assert.equal(approved.plan.status, 'approved');

    assert.throws(() => env.tasks.linkGit(t0.id, { pr_url: 'javascript:alert(1)' }), /http:\/\/ o https:\/\//);
    const git = env.tasks.linkGit(t0.id, { pr_url: 'https://github.com/JSOTELD/Agile-Forge/pull/1', branch: 'feat/v4' });
    assert.equal(git.git_meta.branch, 'feat/v4');

    env.tasks.claimTask(t0.id, 'backend_architect');
    env.tasks.reserveFiles(t0.id, { role_key: 'backend_architect', files: ['src/db/database.ts'] });
    assert.throws(() => env.tasks.reserveFiles(t1.id, { role_key: 'frontend_master', files: ['src/db/database.ts'] }), /Conflicto de reserva/);
    assert.equal(env.tasks.heartbeatTask(t0.id, 'backend_architect').leases_renewed, 1);

    const sub = env.tasks.submitForReview(t0.id, {
      role_key: 'backend_architect',
      files_changed: ['../../etc/passwd', 'package.json'],
      tests_run: ['npm test'],
      summary: 'Verificación de entrega con chequeo anti path traversal',
      verify_git: true,
    });
    assert.deepEqual(sub.git_verification.outside_workspace, ['../../etc/passwd']);
    assert.equal(sub.git_verification.all_exist, false);
    assert.equal(env.tasks.listFileLeases(undefined, t0.id).count, 0);
  } finally {
    env.adb.close();
    fs.rmSync(env.dir, { recursive: true, force: true });
  }
});

test('v4 gobernanza QA + firma humana + ADRs + memorias + reuniones + sprints', () => {
  const env = makeTempEnv();
  try {
    const t = env.tasks.createTask({ title: 'Flujo QA independiente v4', assigned_to: 'backend_architect', story_points: 5, priority: 'alta' });
    env.tasks.claimTask(t.id, 'backend_architect');
    env.tasks.submitForReview(t.id, {
      role_key: 'backend_architect',
      files_changed: ['src/index.ts'],
      tests_run: ['npm test: 5 ok'],
      summary: 'Implementación completa con pruebas de contrato en verde',
    });

    // El autor no puede auto-aprobarse ni completar por MCP
    assert.throws(() => env.tasks.updateTaskStatus(t.id, 'completada', 'skip', 'backend_architect', 'mcp'), /Solo el panel web/);
    assert.throws(() => env.tasks.reviewTask(t.id, { decision: 'approve', checklist: ['ok'], reviewer_role: 'backend_architect', verification: { commands_run: ['npm test'], notes: 'Verificación técnica completa en entorno temporal.' } }), /can_review_tasks/);

    // QA aprueba con firma humana encendida -> queda en revision con qa_approved
    const qa = env.tasks.reviewTask(t.id, {
      decision: 'approve',
      checklist: ['DoD cumplida', 'Pruebas verdes'],
      reviewer_role: 'qa_security_guard',
      verification: { commands_run: ['npm test'], notes: 'Auditoría QA independiente aprobada sin hallazgos.' },
    });
    assert.equal(qa.status, 'revision');
    assert.equal(qa.waiting_human_signoff, true);

    // Panel web da firma humana -> completada
    const done = env.tasks.updateTaskStatus(t.id, 'completada', 'Firma humana', 'user', 'web');
    assert.equal(done.status, 'completada');

    // ADRs, Memorias, Reuniones + action_items y Sprints
    const adr = env.extras.recordDecision({ title: 'Usar node:sqlite nativo', context: 'Eliminar PHP/XAMPP', decision: 'Node 22+ node:sqlite WAL' });
    assert.match(adr.decision.id, /^ADR-\d+$/);

    const mem = env.extras.remember({ title: 'Lección WAL', content: 'Usar BEGIN IMMEDIATE en todas las mutaciones', role_id: 'backend_architect', importance: 8 });
    assert.equal(env.extras.listMemories({ role: 'backend_architect' }).count, 1);
    env.extras.forget(mem.memory.id, false);
    assert.equal(env.extras.listMemories({ role: 'backend_architect' }).count, 0);

    const meet = env.extras.startMeeting({ title: 'Planning v4', meeting_type: 'planning', participants: ['director', 'backend_architect'] });
    env.extras.addMeetingTurn(meet.meeting.id, { role_id: 'director', statement: 'Priorizamos el motor TypeScript.' });
    const closed = env.extras.closeMeeting(meet.meeting.id, {
      resolution: 'Aprobado arrancar Fase 2',
      action_items: [{ title: 'Historia derivada de reunión', assigned_to: 'frontend_master', story_points: 3, priority: 'media' }],
    });
    assert.equal(closed.created_tasks.length, 1);
    assert.throws(() => env.extras.addMeetingTurn(meet.meeting.id, { role_id: 'director', statement: 'Turno tardío' }), /cerrada/);

    const st = env.extras.getSprintStatus();
    assert.equal(st.completed_points, 5);
    const sp2 = env.extras.startSprint({ name: 'Sprint 2: Hub Multi-LLM' });
    assert.equal(sp2.sprint.number, 2);
  } finally {
    env.adb.close();
    fs.rmSync(env.dir, { recursive: true, force: true });
  }
});

test('v4 HTTP unificado + seguridad (401/403) + Streamable HTTP MCP in-process', async () => {
  const env = makeTempEnv();
  const started = await startUnifiedHttpServer(env);
  const base = `http://127.0.0.1:${started.port}`;
  try {
    assert.equal((await fetch(`${base}/api/health`)).status, 200);
    assert.equal((await fetch(`${base}/api/overview`)).status, 401);

    const badOrigin = await fetch(`${base}/api/overview`, {
      headers: { origin: 'https://evil.example.com', authorization: `Bearer ${env.cfg.apiToken}` },
    });
    assert.equal(badOrigin.status, 403);

    const stds = await fetch(`${base}/api/standards`, { headers: { authorization: `Bearer ${env.cfg.viewToken}` } });
    assert.equal(stds.status, 200);
    assert.equal((await stds.json()).count, 11);

    const viewWrite = await fetch(`${base}/api/tasks`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${env.cfg.viewToken}` },
      body: JSON.stringify({ title: 'No permitido' }),
    });
    assert.equal(viewWrite.status, 403);

    const mcpInit = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        authorization: `Bearer ${env.cfg.apiToken}`,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'v4-test', version: '1' } } }),
    });
    assert.equal(mcpInit.status, 200);
    assert.ok((await mcpInit.text()).includes('4.0.0'));
  } finally {
    await new Promise((r) => started.server.close(() => r()));
    env.adb.close();
    fs.rmSync(env.dir, { recursive: true, force: true });
  }
});

test('v4 Fase 3: BitacoraService (Obsidian vault incremental, sanitización y respeto a notas editadas)', () => {
  const env = makeTempEnv();
  const vaultDir = path.join(env.dir, 'vault');
  try {
    env.tasks.createTask({ title: 'Historia con <script>alert(1)</script> y [[link]]', assigned_to: 'backend_architect' });
    env.extras.recordDecision({ title: 'ADR Vault', context: 'Contexto', decision: 'Decisión limpia' });

    const dry = env.bitacora.sync({ outDir: vaultDir, dryRun: true });
    assert.equal(dry.dry_run, true);
    assert.equal(fs.existsSync(path.join(vaultDir, 'Inicio.md')), false);

    const first = env.bitacora.sync({ outDir: vaultDir, dryRun: false });
    assert.ok(first.written >= 16);
    const taskNote = fs.readFileSync(path.join(vaultDir, 'bitacora/historias/US-001.md'), 'utf8');
    assert.ok(!taskNote.includes('<script>'));
    assert.ok(taskNote.includes('[script-removed]'));

    // Editar nota manualmente: la siguiente sincronización no debe pisarla
    fs.appendFileSync(path.join(vaultDir, 'Inicio.md'), '\nNota humana manual\n', 'utf8');
    const second = env.bitacora.sync({ outDir: vaultDir, dryRun: false });
    assert.equal(second.skipped_edited, 1);
    assert.ok(fs.readFileSync(path.join(vaultDir, 'Inicio.md'), 'utf8').includes('Nota humana manual'));
  } finally {
    env.adb.close();
    fs.rmSync(env.dir, { recursive: true, force: true });
  }
});

function connectBundle(bundlePath, dbPath) {
  const child = spawn(process.execPath, [bundlePath], {
    env: { ...process.env, AGILEFORGE_DB_PATH: dbPath, AGILEFORGE_HOME: process.cwd() },
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  let buf = '';
  let nextId = 1;
  const pending = new Map();
  child.stdout.on('data', (chunk) => {
    buf += chunk.toString('utf8');
    let nl;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      try {
        const msg = JSON.parse(line);
        if (msg.id !== undefined && pending.has(msg.id)) {
          pending.get(msg.id)(msg);
          pending.delete(msg.id);
        }
      } catch { /* ignore */ }
    }
  });
  const req = (method, params = {}) => new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => reject(new Error(`Timeout MCP ${method}`)), 15000);
    pending.set(id, (msg) => { clearTimeout(timer); resolve(msg); });
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  });
  return {
    async init() {
      const r = await req('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'bundle-test', version: '1' } });
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
      return r.result;
    },
    async tools() { return (await req('tools/list')).result.tools.map((t) => t.name); },
    async call(name, args = {}) { return (await req('tools/call', { name, arguments: args })).result; },
    async close() {
      if (child.exitCode !== null) return;
      await new Promise((resolve) => {
        child.once('exit', resolve);
        child.kill();
      });
    },
  };
}

test('v4 Fase 3: bundles standalone MCP Control (41 tools) y Vista (17 tools, 0 escritura) in-process', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agileforge-v4-bundle-'));
  const dbPath = path.join(dir, 'bundle.sqlite');
  const control = connectBundle(path.resolve('plugin/agileforge/server/agileforge-mcp.mjs'), dbPath);
  const vista = connectBundle(path.resolve('plugin/agileforge-vista/server/agileforge-vista-mcp.mjs'), dbPath);
  try {
    const cInfo = await control.init();
    assert.equal(cInfo.serverInfo.version, '4.0.0');
    const cTools = await control.tools();
    assert.equal(cTools.length, 41, `Control tiene ${cTools.length} tools: ${cTools.join(',')}`);

    const created = await control.call('create_task', { title: 'Historia desde bundle v4', assigned_to: 'backend_architect' });
    assert.equal(Boolean(created.isError), false);
    assert.equal(created.structuredContent.task.id, 'US-001');

    const vInfo = await vista.init();
    assert.equal(vInfo.serverInfo.name, 'agileforge-vista');
    const vTools = await vista.tools();
    assert.equal(vTools.length, 17, `Vista tiene ${vTools.length} tools: ${vTools.join(',')}`);
    assert.ok(!vTools.includes('create_task'));
    assert.ok(vTools.includes('list_standards'));

    const stds = await vista.call('list_standards', { query: 'cobit' });
    assert.equal(Boolean(stds.isError), false);
    assert.ok(stds.structuredContent.standards.some((s) => s.id === 'gov-cobit-iso38500'));
  } finally {
    await control.close();
    await vista.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
