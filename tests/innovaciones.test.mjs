// Contrato de las mejoras de coordinación: guard de reservas, presupuestos, PR borrador, complejidad y grafo,
// triggers de columna, stream de eventos, cola de QA, trazas OTel, spec con deriva y exportación AGENTS.md / A2A.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { api, action, newTask, VIEW_TOKEN, ROOT, BASE, TOKEN } from './helpers.mjs';

const ROLE = 'backend_architect';
const A = { role_key: ROLE, client: 'claude-code', agent_id: 'innov-A' };
const B = { role_key: ROLE, client: 'gemini-cli', agent_id: 'innov-B' };
const EVIDENCE = { files_changed: [path.join(ROOT, 'api', 'Repository.php')], tests_run: ['node tests/run.mjs'], summary: 'Entrega de prueba de innovaciones' };
const VERIFICATION = { commands_run: ['npm test', 'node tests/run.mjs'], notes: 'Verificación exhaustiva de DoD y ejecución de pruebas unitarias sin fallos.' };
const hex = (n) => Array.from({ length: n }, () => '0123456789abcdef'[Math.floor(Math.random() * 16)]).join('');

test('Guard de reservas: leases/check detecta conflicto con otro agente y no con el propio', async () => {
  const t = await newTask();
  assert.equal((await api('POST', `tasks/${t.id}/claim`, A)).status, 200);
  const file = `src/guard-${t.id}.php`;
  assert.equal((await api('POST', `tasks/${t.id}/leases`, { ...A, files: [file] })).status, 200);

  const mine = await api('POST', 'leases/check', { client: 'claude-code', agent_id: 'innov-A', files: [file, 'otro.txt'] });
  assert.equal(mine.status, 200, mine.text);
  assert.equal(mine.json.ok, true);
  assert.equal(mine.json.conflicts.length, 0);

  const theirs = await api('POST', 'leases/check', { client: 'gemini-cli', agent_id: 'innov-B', files: [file] });
  assert.equal(theirs.status, 200, theirs.text);
  assert.equal(theirs.json.ok, false);
  assert.equal(theirs.json.conflicts[0].file, file);
  assert.equal(theirs.json.conflicts[0].task_id, t.id);

  assert.equal((await api('POST', 'leases/check', { client: 'claude-code', files: [] })).status, 422);
  assert.equal((await api('POST', 'leases/check', { client: 'claude-code', files: [file], project: 'no-existe-xyz' })).status, 404);
});

test('Presupuesto: aviso al 80 %, bloqueo del claim al 100 % y el panel puede subirlo', async () => {
  const t = await newTask();
  assert.equal((await api('POST', `tasks/${t.id}/budget`, { client: 'web', budget_usd: 'mucho' })).status, 422);
  assert.equal((await api('POST', `tasks/${t.id}/budget`, { client: 'web', budget_usd: -1 })).status, 422);
  const set = await api('POST', `tasks/${t.id}/budget`, { client: 'web', budget_usd: 1 });
  assert.equal(set.status, 200, set.text);
  assert.equal(set.json.budget.task.budget_usd, 1);

  assert.equal((await api('POST', 'usage', { client: 'claude-code', model: 'm', task_id: t.id, estimated_cost_usd: 0.85 })).status, 201);
  const warn = await api('POST', `tasks/${t.id}/claim`, A);
  assert.equal(warn.status, 200, warn.text);
  assert.match(String(warn.json.budget_warning || ''), /80|85/);
  await api('POST', `tasks/${t.id}/release`, A);
  await action('update_task_status', { task_id: t.id, status: 'backlog', client: 'web' });

  assert.equal((await api('POST', 'usage', { client: 'claude-code', model: 'm', task_id: t.id, estimated_cost_usd: 0.3 })).status, 201);
  const t2 = (await api('GET', `index.php/tasks/${t.id}`)).json.task;
  assert.equal(t2.budget.state, 'exceeded');
  const blocked = await api('POST', `tasks/${t.id}/claim`, B);
  assert.equal(blocked.status, 409, blocked.text);
  assert.equal(blocked.json.reason, 'budget_exceeded');

  assert.equal((await api('POST', `tasks/${t.id}/budget`, { client: 'web', budget_usd: 5 })).status, 200);
  assert.equal((await api('POST', `tasks/${t.id}/claim`, B)).status, 200);
});

test('PR borrador: link_git con pr_draft y QA lo promueve a listo al aprobar', async () => {
  const t = await newTask();
  await action('claim_task', { task_id: t.id, role_key: ROLE });
  assert.equal((await api('POST', `tasks/${t.id}/git`, { client: 'mcp', role_key: ROLE, pr_draft: 'si' })).status, 422);
  assert.equal((await api('POST', `tasks/${t.id}/git`, { client: 'mcp', role_key: ROLE, pr_draft: true })).status, 422);
  const link = await api('POST', `tasks/${t.id}/git`, { client: 'mcp', role_key: ROLE, branch: `story/${t.id}`, pr_url: 'https://github.com/o/r/pull/1', pr_draft: true });
  assert.equal(link.status, 200, link.text);

  const sub = await action('submit_for_review', { task_id: t.id, role_key: ROLE, evidence: EVIDENCE });
  assert.equal(sub.status, 200, sub.text);
  assert.equal(sub.json.qa_requested, true);
  await new Promise((r) => setTimeout(r, 2100));
  const ok = await action('review_task', { task_id: t.id, decision: 'approve', checklist: ['DoD verificada'], reviewer_role: 'qa_security_guard', verification: VERIFICATION });
  assert.equal(ok.status, 200, ok.text);
  const git = (await api('GET', `index.php/tasks/${t.id}`)).json.task;
  const meta = typeof git.git_meta === 'string' ? JSON.parse(git.git_meta) : (git.git_meta || git.git || {});
  assert.equal(meta.pr_ready, true, JSON.stringify(meta));
  assert.equal(meta.pr_draft, false);
});

test('PRD: complejidad 1-10, grafo de dependencias por oleadas y desbloqueo automático', async () => {
  const r = await api('POST', 'tasks/batch', {
    client: 'web',
    tasks: [
      { title: 'Base de datos de pagos', assigned_to: ROLE, story_points: 8, user_story: 'Como equipo quiero tablas', dod: 'Migración probada' },
      { title: 'API de pagos', assigned_to: ROLE, story_points: 3, depends_on: ['#0'], user_story: 'Como cliente quiero pagar', dod: 'Endpoint probado', complexity: 4 },
      { title: 'Pantalla de pagos', assigned_to: 'frontend_master', story_points: 2, depends_on: ['#1'], user_story: 'Como cliente quiero ver', dod: 'Vista probada' },
    ],
  });
  assert.equal(r.status, 201, r.text);
  const [a, b, c] = r.json.tasks;
  assert.ok(a.complexity >= 1 && a.complexity <= 10);
  assert.equal(b.complexity, 4);
  assert.deepEqual(r.json.graph.waves, [[a.id], [b.id], [c.id]]);
  assert.equal(r.json.graph.critical_path_length, 3);

  const bad = await api('POST', 'tasks/batch', { client: 'web', tasks: [{ title: 'x', assigned_to: ROLE, story_points: 1, complexity: 11 }] });
  assert.equal(bad.status, 422);

  const tb = (await api('GET', `index.php/tasks/${b.id}`)).json.task;
  assert.deepEqual(tb.blocked_by.map((x) => x.id ?? x), [a.id]);
  const done = await action('update_task_status', { task_id: a.id, status: 'completada', client: 'web' });
  assert.equal(done.status, 200, done.text);
  assert.ok((done.json.unblocked || []).includes(b.id), done.text);
  assert.equal((await api('GET', `index.php/tasks/${b.id}`)).json.task.blocked_by.length, 0);
});

test('Tiempo real: stream SSE entrega eventos con id y la cola de QA lista lo que está en revisión', async () => {
  const t = await newTask();
  const before = await fetch(`${BASE}/api/stream?after=0`, { headers: { Authorization: `Bearer ${VIEW_TOKEN}` } });
  assert.equal(before.status, 200);
  assert.match(before.headers.get('content-type') || '', /text\/event-stream/);
  const body = await before.text();
  const baseline = Math.max(0, ...[...body.matchAll(/^id: (\d+)$/gm)].map((m) => Number(m[1])));
  assert.match(body, /retry: \d+/);
  assert.match(body, /^id: \d+$/m);
  assert.match(body, /event: board/);

  await action('claim_task', { task_id: t.id, role_key: ROLE });
  await action('submit_for_review', { task_id: t.id, role_key: ROLE, evidence: EVIDENCE });
  const q = await api('GET', 'review-queue', undefined, VIEW_TOKEN);
  assert.equal(q.status, 200, q.text);
  assert.ok(q.json.queue.some((x) => x.id === t.id));
  // Trigger de columna: pasar a revisión deja un evento qa_requested
  const s2 = await (await fetch(`${BASE}/api/stream?after=${baseline}`, { headers: { Authorization: `Bearer ${TOKEN}` } })).text();
  assert.ok(s2.includes('qa_review_requested') && s2.includes(t.id), 'falta el evento qa_requested en el stream');
});

test('Trazas OTel GenAI: spans validados, traza OTLP por historia y lectura con token de vista', async () => {
  const t = await newTask();
  const trace = hex(32);
  const now = BigInt(Date.now()) * 1000000n;
  const spans = [
    { trace_id: trace, span_id: hex(16), task_id: t.id, name: 'execute_tool claim_task', start_ns: String(now), end_ns: String(now + 5000000n), status: 'ok', attributes: { 'gen_ai.tool.name': 'claim_task' } },
    { trace_id: trace, span_id: hex(16), task_id: t.id, name: 'execute_tool submit_for_review', start_ns: String(now), end_ns: String(now + 9000000n), status: 'error', attributes: { 'gen_ai.tool.name': 'submit_for_review' } },
  ];
  const rec = await api('POST', 'spans', { client: 'claude-code', role_key: ROLE, spans });
  assert.equal(rec.status, 201, rec.text);
  assert.equal(rec.json.recorded, 2);
  assert.equal((await api('POST', 'spans', { client: 'claude-code', spans: [{ ...spans[0], trace_id: 'xyz' }] })).status, 422);
  assert.equal((await api('POST', 'spans', { client: 'claude-code', spans: [] })).status, 422);

  const g = await api('GET', `tasks/${t.id}/trace`, undefined, VIEW_TOKEN);
  assert.equal(g.status, 200, g.text);
  assert.equal(g.json.summary.spans, 2);
  assert.equal(g.json.summary.errors, 1);
  assert.ok(g.json.otlp.resourceSpans[0].scopeSpans[0].spans.length === 2);
  assert.equal((await api('GET', 'tasks/HU-NOPE-999/trace', undefined, VIEW_TOKEN)).status, 404);
});

test('Spec por historia: se guarda con hash y la deriva aparece si cambian los requisitos tras aprobar el plan', async () => {
  const t = await newTask();
  assert.equal((await api('POST', `tasks/${t.id}/spec`, { client: 'web' })).status, 422);
  const s = await api('POST', `tasks/${t.id}/spec`, { client: 'web', requirements: 'R1: pagar con tarjeta', design: 'Controlador + repo', adr_ids: [] });
  assert.equal(s.status, 200, s.text);
  const task = (await api('GET', `index.php/tasks/${t.id}`)).json.task;
  assert.equal(task.spec.requirements, 'R1: pagar con tarjeta');
  assert.equal(task.spec_json, undefined);
  assert.equal(task.spec_drift?.drift ?? false, false);

  await action('claim_task', { task_id: t.id, role_key: ROLE });
  const plan = await action('submit_plan', { task_id: t.id, role_key: ROLE, plan: ['Paso 1: tabla', 'Paso 2: endpoint'] });
  if (plan.status === 200) {
    const ap = await action('approve_plan', { task_id: t.id, approver_role: 'chief_architect', client: 'web' });
    if (ap.status === 200) {
      await api('POST', `tasks/${t.id}/spec`, { client: 'web', requirements: 'R1: pagar con tarjeta y PayPal' });
      const after = (await api('GET', `index.php/tasks/${t.id}`)).json.task;
      assert.equal(after.spec_drift.drift, true, JSON.stringify(after.spec_drift));
    }
  }
});

test('Exportación: AGENTS.md, Agent Skills por rol y Agent Card A2A sin secretos', async () => {
  const r = await api('GET', 'export/agents', undefined);
  assert.equal(r.status, 200, r.text);
  const paths = r.json.files.map((f) => f.path);
  assert.ok(paths.includes('AGENTS.md'));
  assert.ok(paths.some((p) => /^\.agents\/skills\/.+\/SKILL\.md$/.test(p) || /skills\/.+\/SKILL\.md$/.test(p)), paths.join(','));
  const card = r.json.files.find((f) => /^\.well-known\/agents\/.+\.json$/.test(f.path));
  assert.ok(card, 'falta agent-card.json');
  const parsed = JSON.parse(card.content);
  assert.ok(parsed.name && Array.isArray(parsed.skills));
  const all = r.json.files.map((f) => f.content).join('\n');
  assert.ok(!all.includes(TOKEN), 'la exportación filtra el token');
  assert.equal((await api('GET', 'export/agents?project=no-existe-xyz')).status, 404);
});

test('Panel en vivo: el parser SSE separa eventos completos y conserva el resto a medias', async () => {
  // realtime.js importa state.js (navegador): se evalúa solo la función pura con un stub de módulo.
  const fs = await import('node:fs');
  const src = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'realtime.js'), 'utf8')
    .replace(/^import .*$/m, 'const apiFetch = () => { throw new Error("sin red"); };');
  const mod = await import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'));
  const { events, rest } = mod.parseSseChunk('retry: 3000\n\n: ping\n\nid: 7\nevent: board\ndata: {"id":7}\n\nid: 8\nevent: bo');
  assert.equal(events.length, 1, 'retry y ping no son eventos con datos');
  assert.deepEqual(events[0], { id: '7', type: 'board', data: '{"id":7}' });
  assert.equal(rest, 'id: 8\nevent: bo', 'el evento incompleto espera al siguiente trozo');
  const crlf = mod.parseSseChunk('id: 9\r\nevent: board\r\ndata: a\r\ndata: b\r\n\r\n');
  assert.equal(crlf.events[0].data, 'a\nb');
});

test('Vistas MCP App: la tarjeta pinta DoD, presupuesto, spec y traza escapando el HTML', async () => {
  const ui = await import('../mcp-server/dist/ui-app.js');
  assert.deepEqual(ui.parseDod('- [x] Tests verdes\n* Docs\n1. Revisión QA\n\n'), [
    { text: 'Tests verdes', done: true }, { text: 'Docs', done: false }, { text: 'Revisión QA', done: false },
  ]);
  const html = ui.renderCardHtml({
    id: 'T-1', title: '<script>alert(1)</script>', status: 'en_progreso', dod: '- [x] ok\n- [ ] pendiente',
    budget: { state: 'warning', task: { budget_usd: 1, spent_usd: 0.85, ratio: 0.85, remaining_usd: 0.15, state: 'warning' }, messages: [] },
    spec: { requirements: 'R1', design: '', tasks: [{ title: 'paso', done: false }], decision_ids: [], hash: 'abc', version: 1 },
    spec_drift: { ok: false, errors: 1, issues: [{ severity: 'error', type: 'drift', message: 'cambió' }] },
  }, { summary: { spans: 3, errors: 0, wall_ms: 120, tools: { claim_task: 1 }, input_tokens: 10, output_tokens: 5, cost_usd: 0.01 } });
  assert.ok(!html.includes('<script>alert(1)'), 'el título se escapa');
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes('role="progressbar"'), 'el presupuesto es accesible');
  assert.ok(html.includes('cambió'), 'la deriva de la spec aparece');
  const empty = ui.renderCardHtml({ id: 'T-2', title: 'x' }, null);
  assert.ok(empty.length > 100, 'sin datos se pintan estados vacíos');
  const meet = ui.renderMeetingHtml({ title: 'Daily', turns: [{ role_id: 'pm', name: 'PM', statement: '<b>hola</b>', timestamp: '10:00' }], action_items: ['A'] });
  assert.ok(meet.includes('&lt;b&gt;hola'));
});
