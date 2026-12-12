// Contrato de las mejoras de coordinación: guard de reservas, presupuestos, PR borrador, complejidad y grafo,
// triggers de columna, stream de eventos, cola de QA, trazas OTel, spec con deriva y exportación AGENTS.md / A2A.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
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

test('Presupuesto: un agente no puede ampliarlo ni quitarlo; usage y heartbeat avisan', async () => {
  const t = await newTask();
  assert.equal((await api('POST', `tasks/${t.id}/budget`, { ...A, budget_usd: 1 })).status, 200, 'sin presupuesto previo el agente puede fijar uno');
  const raise = await api('POST', `tasks/${t.id}/budget`, { ...A, budget_usd: 50 });
  assert.equal(raise.status, 403, raise.text);
  assert.equal(raise.json.reason, 'budget_raise_forbidden');
  assert.equal((await api('POST', `tasks/${t.id}/budget`, { ...A, budget_usd: 0 })).status, 403, 'quitar el tope también es ampliarlo');
  assert.equal((await api('POST', `tasks/${t.id}/budget`, { ...A, budget_usd: 0.9 })).status, 200, 'apretarlo sí');

  assert.equal((await api('POST', `tasks/${t.id}/claim`, A)).status, 200);
  const usage = await api('POST', 'usage', { ...A, model: 'm', task_id: t.id, estimated_cost_usd: 0.8 });
  assert.equal(usage.status, 201, usage.text);
  assert.equal(usage.json.budget_exceeded, false);
  assert.match(String(usage.json.budget_warning), /historia al 89 %/);
  assert.equal(usage.json.usage.sprint_id, t.budget?.sprint?.sprint_id ?? usage.json.usage.sprint_id);

  await api('POST', 'usage', { ...A, model: 'm', task_id: t.id, estimated_cost_usd: 0.2 });
  const hb = await api('POST', `tasks/${t.id}/heartbeat`, A);
  assert.equal(hb.status, 200, hb.text);
  assert.equal(hb.json.budget_exceeded, true);
  assert.match(String(hb.json.budget_warning), /humano/);
  assert.equal((await api('POST', `tasks/${t.id}/budget`, { client: 'web', budget_usd: 5 })).status, 200, 'el panel sí lo amplía');
});

test('Presupuesto de sprint: bloquea tomas al agotarse y solo el panel lo amplía', async () => {
  const t = await newTask();
  const before = (await api('GET', `index.php/tasks/${t.id}`)).json.task.budget;
  const spent = Number(before.sprint.spent_usd || 0);
  try {
    const set = await api('POST', 'sprint/budget', { ...A, budget_usd: Number((spent + 0.01).toFixed(2)) + 0.01 });
    assert.equal(set.status, 200, set.text);
    await api('POST', 'usage', { ...A, model: 'm', task_id: t.id, estimated_cost_usd: 0.05 });
    const blocked = await api('POST', `tasks/${t.id}/claim`, B);
    assert.equal(blocked.status, 409, blocked.text);
    assert.equal(blocked.json.reason, 'budget_exceeded');
    assert.match(blocked.json.error, /sprint/);
    const raise = await api('POST', 'sprint/budget', { ...A, budget_usd: 1000 });
    assert.equal(raise.status, 403, raise.text);
    assert.equal((await action('update_sprint_budget', { budget_usd: 1000, client: 'claude-code' })).status, 403, 'la acción del panel sin prueba web tampoco');
  } finally {
    const reset = await api('POST', 'sprint/budget', { client: 'web', budget_usd: 0 });
    assert.equal(reset.status, 200, reset.text);
  }
});

const gitMeta = async (id) => {
  const t = (await api('GET', `index.php/tasks/${id}`)).json.task;
  return typeof t.git_meta === 'string' ? JSON.parse(t.git_meta) : (t.git_meta || {});
};

test('PR borrador: listo solo al completarse la historia (firma humana) y se revoca al reabrir', async () => {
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
  // Con firma humana activa, QA no basta: el PR sigue en borrador y la respuesta lo explica
  assert.equal(ok.json.pr_url, 'https://github.com/o/r/pull/1');
  assert.equal(ok.json.pr_ready, false, ok.text);
  assert.match(ok.json.pr_notice, /firma humana/);
  assert.ok(Array.isArray(ok.json.unblocked), ok.text);
  assert.ok(!(await gitMeta(t.id)).pr_ready);

  // La firma humana (cliente web) completa la historia: ahora sí está lista; pr_draft lo cambia gh pr ready
  const signed = await action('update_task_status', { task_id: t.id, status: 'completada', client: 'web' });
  assert.equal(signed.status, 200, signed.text);
  let meta = await gitMeta(t.id);
  assert.equal(meta.pr_ready, true, JSON.stringify(meta));
  assert.equal(meta.pr_draft, true, 'markPrReady no toca pr_draft: lo cambia worktree ready tras gh pr ready');
  assert.ok(meta.pr_ready_at);

  // Reabrir la historia revoca la marca
  const reopen = await action('update_task_status', { task_id: t.id, status: 'en_progreso', client: 'web' });
  assert.equal(reopen.status, 200, reopen.text);
  meta = await gitMeta(t.id);
  assert.equal(meta.pr_ready, false, JSON.stringify(meta));
  assert.equal(meta.pr_ready_at, undefined);

  // Sin PR enlazado: el aviso lo dice
  const n = await newTask();
  await action('claim_task', { task_id: n.id, role_key: ROLE });
  assert.equal((await action('submit_for_review', { task_id: n.id, role_key: ROLE, evidence: EVIDENCE })).status, 200);
  await new Promise((r) => setTimeout(r, 2100));
  const rc = await action('review_task', { task_id: n.id, decision: 'request_changes', checklist: ['Falta prueba'], reviewer_role: 'qa_security_guard', verification: VERIFICATION, notes: 'Añadir prueba de regresión del caso límite.' });
  assert.equal(rc.status, 200, rc.text);
  assert.equal(rc.json.pr_ready, false);
  assert.equal(rc.json.pr_notice, undefined, 'el aviso de PR solo acompaña a la aprobación');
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
  // Una dependencia inexistente dejaría la historia bloqueada para siempre: 422 y el lote no se crea (todo o nada)
  const ghost = await api('POST', 'tasks/batch', { client: 'web', tasks: [
    { title: 'Historia válida del lote', assigned_to: ROLE, story_points: 1 },
    { title: 'Depende de un fantasma', assigned_to: ROLE, story_points: 1, depends_on: ['NO-EXISTE-999'] },
  ] });
  assert.equal(ghost.status, 422, ghost.text);
  assert.match(ghost.json.error, /NO-EXISTE-999/);
  const all = (await api('GET', 'index.php/tasks')).json.tasks || [];
  assert.ok(!all.some((x) => x.title === 'Historia válida del lote'), 'el lote fallido no debe dejar historias');

  const tb = (await api('GET', `index.php/tasks/${b.id}`)).json.task;
  assert.deepEqual(tb.blocked_by.map((x) => x.id ?? x), [a.id]);
  const done = await action('update_task_status', { task_id: a.id, status: 'completada', client: 'web' });
  assert.equal(done.status, 200, done.text);
  assert.ok((done.json.unblocked || []).includes(b.id), done.text);
  assert.equal((await api('GET', `index.php/tasks/${b.id}`)).json.task.blocked_by.length, 0);

  // Dependencia externa ya completada: no retrasa la oleada; una pendiente sí
  const ext = await api('POST', 'tasks/batch', { client: 'web', tasks: [
    { title: 'Sobre base ya hecha', assigned_to: ROLE, story_points: 1, depends_on: [a.id] },
    { title: 'Sobre API pendiente', assigned_to: ROLE, story_points: 1, depends_on: [b.id] },
  ] });
  assert.equal(ext.status, 201, ext.text);
  const [e0, e1] = ext.json.tasks;
  assert.deepEqual(ext.json.graph.waves, [[e0.id], [e1.id]]);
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

test('Tiempo real: Last-Event-ID reanuda sin duplicar, el stream aísla por proyecto y la cola trae PR, DoD y paginación', async () => {
  const sse = async (qs, headers = {}) => {
    const r = await fetch(`${BASE}/api/stream${qs}`, { headers: { Authorization: `Bearer ${VIEW_TOKEN}`, ...headers } });
    assert.equal(r.status, 200);
    const text = await r.text();
    return { text, ids: [...text.matchAll(/^id: (\d+)$/gm)].map((m) => Number(m[1])) };
  };
  const start = await sse('?after=0');
  const baseline = Math.max(0, ...start.ids);

  const t = await newTask();
  await action('claim_task', { task_id: t.id, role_key: ROLE });
  // Last-Event-ID (lo que manda el navegador al reconectar) gana a ?after y solo entrega lo posterior
  const resumed = await sse('?after=0', { 'Last-Event-ID': String(baseline) });
  assert.ok(resumed.ids.length > 0 && resumed.ids.every((id) => id > baseline), 'Last-Event-ID debe reanudar tras el último id visto');
  assert.ok(resumed.text.includes(t.id));
  const last = Math.max(...resumed.ids);
  const again = await sse('', { 'Last-Event-ID': String(last) });
  assert.equal(again.ids.filter((id) => id <= last).length, 0, 'no debe repetir eventos ya entregados');

  // Aislamiento: un evento de otro proyecto no aparece en el stream del proyecto por defecto, y al revés
  const projects = (await action('list_projects')).json?.projects || [];
  const home = (projects.find((p) => Number(p.active) === 1) || {}).id || 'default';
  const p2 = await action('create_project', { name: 'SSE aislado ' + Date.now(), path: ROOT, client: 'web' });
  assert.equal(p2.status, 200, p2.text);
  const p2Id = p2.json.project_id;
  assert.ok(p2Id, p2.text);
  const sw = await action('switch_project', { project_id: home });
  assert.equal(sw.status, 200, sw.text);
  const other = await action('create_task', { title: 'Historia de otro proyecto', project_id: p2Id, client: 'web' });
  assert.equal(other.status, 201, other.text);
  const otherId = other.json.task.id;
  await action('update_task_status', { task_id: otherId, status: 'en_progreso', client: 'web' });
  const own = await sse(`?after=${baseline}`);
  assert.ok(!own.text.includes(otherId), 'el stream del proyecto activo no debe filtrar eventos de otro proyecto');
  const foreign = await sse(`?project=${encodeURIComponent(p2Id)}&after=${baseline}`);
  assert.ok(foreign.text.includes(otherId), 'el stream del otro proyecto debe tener su evento');
  assert.ok(!foreign.text.includes(t.id), 'el stream del otro proyecto no debe ver historias del proyecto por defecto');
  const missing = await fetch(`${BASE}/api/stream?project=no-existe-xyz`, { headers: { Authorization: `Bearer ${VIEW_TOKEN}` } });
  assert.equal(missing.status, 404);
  await missing.text();

  // Cola de QA: DoD, PR enlazado y paginación estable
  const linked = await api('POST', `tasks/${t.id}/git`, { client: 'mcp', role_key: ROLE, branch: 'feat/cola', pr_url: 'https://github.com/o/r/pull/9', pr_draft: true });
  assert.equal(linked.status, 200, linked.text);
  await action('submit_for_review', { task_id: t.id, role_key: ROLE, evidence: EVIDENCE });
  const u = await newTask();
  await action('claim_task', { task_id: u.id, role_key: ROLE });
  await action('submit_for_review', { task_id: u.id, role_key: ROLE, evidence: EVIDENCE });
  const all = await api('GET', 'review-queue?limit=100', undefined, VIEW_TOKEN);
  assert.equal(all.status, 200, all.text);
  const item = all.json.queue.find((x) => x.id === t.id);
  assert.ok(item, 'la historia entregada debe estar en la cola');
  assert.equal(item.pr_url, 'https://github.com/o/r/pull/9');
  assert.equal(item.pr_draft, true);
  assert.equal(typeof item.dod, 'string');
  assert.ok(item.dod.length > 0, 'la cola debe incluir la DoD');
  assert.equal(all.json.total, all.json.queue.length);
  const page1 = await api('GET', 'review-queue?limit=1&offset=0', undefined, VIEW_TOKEN);
  const page2 = await api('GET', 'review-queue?limit=1&offset=1', undefined, VIEW_TOKEN);
  assert.equal(page1.json.count, 1);
  assert.equal(page1.json.next_offset, 1);
  assert.equal(page1.json.total, all.json.total);
  assert.notEqual(page1.json.queue[0].id, page2.json.queue[0].id);
  assert.equal(page1.json.queue[0].id, all.json.queue[0].id);
  const bad = await api('GET', 'review-queue?limit=500', undefined, VIEW_TOKEN);
  assert.equal(bad.status, 422);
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

test('Trazas OTel: raíz invoke_agent con upsert, spans de otro proyecto descartados y borrado en cascada', async () => {
  const t = await newTask();
  const trace = hex(32);
  const root = hex(16);
  const now = BigInt(Date.now()) * 1000000n;
  const rootSpan = (end) => ({ trace_id: trace, span_id: root, task_id: t.id, name: 'invoke_agent agileforge', start_ns: String(now), end_ns: String(end), status: 'ok', attributes: { 'gen_ai.operation.name': 'invoke_agent' } });
  const child = { trace_id: trace, span_id: hex(16), parent_span_id: root, task_id: t.id, name: 'execute_tool get_task', start_ns: String(now), end_ns: String(now + 2000000n), status: 'ok', attributes: { 'gen_ai.operation.name': 'execute_tool', 'gen_ai.tool.name': 'get_task' } };
  assert.equal((await api('POST', 'spans', { client: 'claude-code', spans: [rootSpan(now + 2000000n), child] })).status, 201);
  // Reenvío del raíz con el fin alargado: se actualiza, no se duplica
  const again = await api('POST', 'spans', { client: 'claude-code', spans: [rootSpan(now + 7000000n)] });
  assert.equal(again.status, 201, again.text);
  // task_id obligatorio; historia inexistente se descarta sin error
  const noTask = { ...child, span_id: hex(16) };
  delete noTask.task_id;
  assert.equal((await api('POST', 'spans', { client: 'claude-code', spans: [noTask] })).status, 422);
  const ghost = await api('POST', 'spans', { client: 'claude-code', spans: [{ ...child, span_id: hex(16), task_id: 'HU-NOPE-999' }] });
  assert.equal(ghost.json.recorded, 0);
  assert.equal(ghost.json.skipped, 1);

  const g = await api('GET', `tasks/${t.id}/trace`, undefined, VIEW_TOKEN);
  assert.equal(g.status, 200, g.text);
  const spans = g.json.otlp.resourceSpans[0].scopeSpans[0].spans;
  assert.equal(spans.length, 2, 'raíz + 1 hijo, sin duplicar el raíz');
  const r = spans.find((s) => s.spanId === root);
  assert.equal(r.endTimeUnixNano, String(now + 7000000n));
  assert.equal(r.kind, 1);
  assert.equal(spans.find((s) => s.spanId === child.span_id).parentSpanId, root);
  assert.equal(g.json.summary.tool_calls, 1, 'el raíz no cuenta como llamada a herramienta');
  assert.ok(g.json.summary.tools.get_task, g.text);

  // Un agente con otro proyecto activo no puede escribir ni leer la traza de esta historia
  const projects = (await action('list_projects')).json?.projects || [];
  const home = (projects.find((p) => Number(p.active) === 1) || {}).id || 'default';
  const p2 = await action('create_project', { name: 'Traza aislada ' + Date.now(), path: ROOT, client: 'web' });
  const p2Id = p2.json.project_id;
  assert.ok(p2Id, p2.text);
  try {
    assert.equal((await action('switch_project', { project_id: p2Id })).status, 200);
    const cross = await api('POST', 'spans', { client: 'claude-code', spans: [{ ...child, span_id: hex(16) }] });
    assert.equal(cross.json.recorded, 0, cross.text);
    assert.equal(cross.json.skipped, 1);
    const crossRead = await api('GET', `tasks/${t.id}/trace`, undefined, TOKEN, { as: 'claude-code' });
    assert.equal(crossRead.status, 409, crossRead.text);
  } finally {
    assert.equal((await action('switch_project', { project_id: home })).status, 200);
  }

  // Borrar la historia borra sus spans
  const del = await action('delete_task', { task_id: t.id, confirm: true, client: 'web' });
  assert.equal(del.status, 200, del.text);
  const recreated = await api('POST', 'spans', { client: 'claude-code', spans: [{ ...child, span_id: hex(16) }] });
  assert.equal(recreated.json.recorded, 0, 'sin historia no hay spans');
});

test('ToolTracer: hijos con parent del raíz invoke_agent, atributos OTel GenAI/MCP y vaciado al salir', async () => {
  const { ToolTracer, flushOnExit } = await import(pathToFileURL(path.join(ROOT, 'mcp-server', 'dist', 'tools', 'spans.js')).href);
  const posts = [];
  const tracer = new ToolTracer({ cfg: { client: 'claude-code' }, post: async (p, body) => { posts.push([p, body]); return {}; } }, 'backend_architect');
  const start = (BigInt(Date.now()) * 1000000n).toString();
  tracer.record('claim_task', 'HU-1', start, false);
  tracer.record('submit_for_review', 'HU-1', start, true);
  await tracer.flush();
  assert.equal(posts.length, 1);
  const [p, body] = posts[0];
  assert.equal(p, 'spans');
  assert.equal(body.role_key, 'backend_architect');
  const [root, a, b] = body.spans;
  assert.equal(root.attributes['gen_ai.operation.name'], 'invoke_agent');
  assert.equal(root.status, 'error');
  assert.equal(root.parent_span_id, undefined);
  for (const s of [a, b]) {
    assert.equal(s.parent_span_id, root.span_id);
    assert.equal(s.trace_id, root.trace_id);
    assert.equal(s.attributes['gen_ai.operation.name'], 'execute_tool');
    assert.equal(s.attributes['mcp.method.name'], 'tools/call');
    assert.equal(s.attributes['mcp.session.id'], tracer.sessionId);
    assert.ok(!('gen_ai.system' in s.attributes));
  }
  assert.equal(b.attributes['error.type'], 'tool_error');
  await tracer.flush();
  assert.equal(posts.length, 1, 'sin cambios no se reenvía el raíz');
  tracer.record('get_task', 'HU-1', start, false);

  // flushOnExit: SIGTERM vacía la cola y sale con 143
  const handlers = {};
  let exitCode = null;
  const fakeProc = { once: (ev, fn) => { handlers[ev] = fn; }, stdin: { once: (ev, fn) => { handlers['stdin:' + ev] = fn; } }, exit: (c) => { exitCode = c; } };
  flushOnExit(tracer, fakeProc);
  assert.ok(handlers.beforeExit && handlers.SIGINT && handlers.SIGTERM && handlers['stdin:end']);
  handlers.SIGTERM();
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(exitCode, 143);
  assert.equal(posts.length, 2);
  assert.equal(posts[1][1].spans[0].end_ns >= start, true);
  assert.equal(posts[1][1].spans.length, 2, 'raíz actualizado + nuevo hijo');
});

test('Spec por historia: se guarda con hash y la deriva aparece si cambian los requisitos tras aprobar el plan', async () => {
  const t = await newTask();
  assert.equal((await api('POST', `tasks/${t.id}/spec`, { client: 'web' })).status, 422);
  assert.equal((await api('POST', `tasks/${t.id}/spec`, { client: 'web', requirements: 'R1', decision_ids: ['x'.repeat(41)] })).status, 422);
  const s = await api('POST', `tasks/${t.id}/spec`, { client: 'web', requirements: 'R1: pagar con tarjeta', design: 'Controlador + repo', tasks: ['tabla', 'endpoint'] });
  assert.equal(s.status, 200, s.text);
  const task = (await api('GET', `index.php/tasks/${t.id}`)).json.task;
  assert.equal(task.spec.requirements, 'R1: pagar con tarjeta');
  assert.equal(task.spec_json, undefined);
  assert.equal(task.spec_drift.ok, true, JSON.stringify(task.spec_drift));
  assert.ok(task.spec_drift.issues.some((i) => i.type === 'spec_tasks_pending' && i.count === 2));

  await action('claim_task', { task_id: t.id, role_key: ROLE });
  const plan = await api('POST', `tasks/${t.id}/plan`, { role_key: ROLE, summary: 'Tabla de pagos y endpoint', steps: ['tabla', 'endpoint'], client: 'web' });
  assert.equal(plan.status, 200, plan.text);
  const ap = await api('POST', `tasks/${t.id}/plan/approve`, { decision: 'approve', reviewer_role: 'qa_security_guard', client: 'web' });
  assert.equal(ap.status, 200, ap.text);
  // Marcar avance no cambia el hash: no hay deriva frente al plan aprobado
  const mark = await api('POST', `tasks/${t.id}/spec-task`, { index: 0, done: true, client: 'web' });
  assert.equal(mark.status, 200, mark.text);
  assert.equal(mark.json.spec.tasks[0].done, true);
  assert.equal(mark.json.drift.ok, true, JSON.stringify(mark.json.drift));
  assert.equal((await api('POST', `tasks/${t.id}/spec-task`, { index: 9, done: true, client: 'web' })).status, 404);
  assert.equal((await api('POST', `tasks/${t.id}/spec-task`, { index: '0', done: true, client: 'web' })).status, 422);

  await api('POST', `tasks/${t.id}/spec`, { client: 'web', requirements: 'R1: pagar con tarjeta y PayPal' });
  const after = (await api('GET', `index.php/tasks/${t.id}`)).json.task;
  assert.equal(after.spec_drift.ok, false, JSON.stringify(after.spec_drift));
  assert.ok(after.spec_drift.issues.some((i) => i.type === 'spec_changed_after_plan'));
});

test('Spec ligada a ADR: ADR derogada o de otro proyecto es deriva y bloquea la entrega salvo reconocimiento', async () => {
  const code = `ADR-T${hex(6)}`;
  const rec = await api('POST', 'decisions', { id: code, title: 'Pagos vía pasarela', decision: 'Usar pasarela externa', status: 'accepted' });
  assert.equal(rec.status, 201, rec.text);
  const t = await newTask();
  await action('claim_task', { task_id: t.id, role_key: ROLE });
  const s = await api('POST', `tasks/${t.id}/spec`, { client: 'web', requirements: 'R1: cobrar', decision_ids: [code, 'ADR-NOEXISTE'] });
  assert.equal(s.status, 200, s.text);
  assert.deepEqual(s.json.drift.issues.filter((i) => i.severity === 'error').map((i) => i.type), ['decision_missing']);

  // Con ADR vigente del proyecto la entrega pasa; con deriva se bloquea
  await api('POST', `tasks/${t.id}/spec`, { client: 'web', requirements: 'R1: cobrar', decision_ids: [code] });
  await api('POST', 'decisions', { id: code, title: 'Pagos vía pasarela', decision: 'Usar pasarela externa', status: 'deprecated' });
  const drift = (await api('GET', `index.php/tasks/${t.id}`)).json.task.spec_drift;
  assert.ok(drift.issues.some((i) => i.type === 'decision_not_current' && i.decision_id === code), JSON.stringify(drift));

  const blocked = await action('submit_for_review', { task_id: t.id, role_key: ROLE, evidence: EVIDENCE });
  assert.equal(blocked.status, 409, blocked.text);
  assert.equal(blocked.json.reason, 'spec_drift');
  const shortAck = await action('submit_for_review', { task_id: t.id, role_key: ROLE, evidence: { ...EVIDENCE, acknowledge_drift: 'vale' } });
  assert.equal(shortAck.status, 409);
  const ok = await action('submit_for_review', { task_id: t.id, role_key: ROLE, evidence: { ...EVIDENCE, acknowledge_drift: 'La ADR se deroga en este mismo sprint; QA lo revisa.' } });
  assert.equal(ok.status, 200, ok.text);
  const ev = (await api('GET', `index.php/tasks/${t.id}`)).json.task;
  assert.match(ev.review_evidence?.acknowledge_drift ?? '', /deroga/, 'el reconocimiento queda en la evidencia para QA');
  assert.equal(ev.review_evidence.spec_drift.ok, false);

  // Una ADR homónima de otro proyecto no respalda la spec
  const origin = (await action('list_projects', {})).json.projects.find((p) => p.active)?.id;
  assert.ok(origin);
  const p2 = await action('create_project', { name: `spec-${hex(4)}` });
  try {
    await action('switch_project', { project_id: origin });
    const otherCode = `ADR-O${hex(6)}`;
    assert.equal((await api('POST', 'decisions', { id: otherCode, title: 'Otra', decision: 'Otra', project_id: p2.json.project_id })).status, 201);
    const t2 = await newTask();
    const s2 = await api('POST', `tasks/${t2.id}/spec`, { client: 'web', requirements: 'R1', decision_ids: [otherCode] });
    assert.ok(s2.json.drift.issues.some((i) => i.type === 'decision_missing' && i.decision_id === otherCode), JSON.stringify(s2.json.drift));
  } finally {
    await action('switch_project', { project_id: origin });
  }
});

test('Exportación: AGENTS.md, Agent Skills válidos y una Agent Card A2A honesta sin secretos', async () => {
  const r = await api('GET', 'export/agents', undefined);
  assert.equal(r.status, 200, r.text);
  const paths = r.json.files.map((f) => f.path);
  assert.ok(paths.includes('AGENTS.md'));
  assert.ok(r.json.roles > 0);

  // Agent Skills: name según la especificación y igual al nombre de la carpeta; description no vacía ≤1024
  const skills = r.json.files.filter((f) => /^\.agents\/skills\/[^/]+\/SKILL\.md$/.test(f.path));
  assert.equal(skills.length, r.json.roles);
  for (const f of skills) {
    const dir = f.path.split('/')[2];
    const fm = f.content.match(/^---\nname: (.+)\ndescription: (.+)\n---\n/);
    assert.ok(fm, `frontmatter inválido en ${f.path}`);
    assert.equal(fm[1], dir);
    assert.match(fm[1], /^[a-z0-9]+(-[a-z0-9]+)*$/);
    assert.ok(fm[1].length <= 64);
    const desc = JSON.parse(fm[2]);
    assert.ok(desc.length > 0 && desc.length <= 1024);
  }

  // Una sola tarjeta en la ruta well-known de A2A, con los campos de descubrimiento y sin endpoint inventado
  const cards = r.json.files.filter((f) => f.path.startsWith('.well-known/'));
  assert.deepEqual(cards.map((f) => f.path), ['.well-known/agent-card.json']);
  const card = JSON.parse(cards[0].content);
  for (const k of ['protocolVersion', 'name', 'description', 'version', 'capabilities', 'defaultInputModes', 'defaultOutputModes', 'skills']) {
    assert.ok(card[k] !== undefined, `falta ${k}`);
  }
  assert.equal(card.url, undefined, 'no anuncia un endpoint A2A que no existe');
  assert.equal(card.preferredTransport, undefined);
  assert.equal(card.capabilities.streaming, false);
  assert.equal(card.skills.length, r.json.roles);
  for (const s of card.skills) assert.ok(s.id && s.name && s.description && Array.isArray(s.tags));
  assert.doesNotMatch(card.provider.url, /\/api\/?$|\/api\/api/, 'la URL del proveedor es la raíz de la app');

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

test('Panel en vivo: el cliente reanuda con Last-Event-ID, pide su proyecto, no marca caída en el cierre normal y se pausa oculto', async () => {
  const fs = await import('node:fs');
  const calls = [];
  globalThis.__afFetch = (url, opts) => {
    calls.push({ url, lastId: opts.headers['Last-Event-ID'] || null });
    const n = calls.length;
    const body = new ReadableStream({ start(c) {
      c.enqueue(new TextEncoder().encode(`id: ${n}\nevent: board\ndata: {"id":${n}}\n\n`));
      c.close(); // cierre normal del servidor
    } });
    opts.signal.addEventListener('abort', () => {});
    return Promise.resolve(new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } }));
  };
  const src = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'realtime.js'), 'utf8')
    .replace(/^import .*$/m, 'const apiFetch = (u, o) => globalThis.__afFetch(u, o);');
  const mod = await import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'));
  const listeners = {};
  const doc = { visibilityState: 'visible', addEventListener: (k, fn) => { listeners[k] = fn; }, removeEventListener: () => {} };
  const statuses = [];
  const events = [];
  const stop = mod.connectBoardStream({ onEvent: (e) => events.push(e.id), onStatus: (v) => statuses.push(v), project: () => 'mi proyecto', doc });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  await wait(800); // primera conexión + una reconexión tras el cierre normal (300 ms)
  assert.ok(calls.length >= 2, 'debe reconectar tras el cierre normal');
  assert.equal(calls[0].url, 'api/index.php/stream?project=mi%20proyecto');
  assert.equal(calls[0].lastId, null);
  assert.equal(calls[1].lastId, '1', 'la reconexión reanuda desde el último id');
  assert.deepEqual(statuses, [true], 'un cierre normal no debe marcar el panel como caído');
  doc.visibilityState = 'hidden';
  listeners.visibilitychange();
  const frozen = calls.length;
  await wait(700);
  assert.equal(calls.length, frozen, 'con la pestaña oculta no se reconecta');
  assert.equal(statuses.at(-1), false);
  doc.visibilityState = 'visible';
  listeners.visibilitychange();
  await wait(100);
  assert.ok(calls.length > frozen, 'al volver a la pestaña se reabre el stream');
  assert.equal(calls[frozen].lastId, String(frozen), 'y reanuda sin perder eventos');
  stop();
  assert.ok(events.length >= 3);
  delete globalThis.__afFetch;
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

test('Vistas MCP App: parseDod ignora encabezados y la traza fallida se muestra, no se oculta', async () => {
  const ui = await import('../mcp-server/dist/ui-app.js');
  assert.deepEqual(ui.parseDod('## Calidad\nCriterios:\n- [ ] Tests: verdes\n# Docs\n2) README'), [
    { text: 'Tests: verdes', done: false }, { text: 'README', done: false },
  ]);
  const html = ui.renderCardHtml({ id: 'T-3', title: 't' }, { error: 'HTTP 500 <x>' });
  assert.ok(html.includes('No se pudo leer la traza: HTTP 500 &lt;x&gt;'), html.slice(-600));
});

test('Vista MCP App de get_task: handshake ui/initialize y pinta el tool-result con textContent', async () => {
  const ui = await import('../mcp-server/dist/ui-app.js');
  const vm = await import('node:vm');
  const html = ui.renderCardViewHtml();
  const script = /<script>([\s\S]*)<\/script>/.exec(html)[1];
  const mk = (tag) => ({
    tag, children: [], attrs: {}, style: {}, className: '', _text: '',
    set textContent(v) { this._text = v; this.children = []; },
    get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); },
    appendChild(c) { this.children.push(c); return c; },
    replaceChildren(...c) { this.children = c; },
    setAttribute(k, v) { this.attrs[k] = v; },
  });
  const root = mk('div');
  const sent = [];
  let onMessage = null;
  const parent = { postMessage: (m) => sent.push(m) };
  const win = { parent, addEventListener: (t, fn) => { if (t === 'message') onMessage = fn; } };
  const doc = { getElementById: () => root, createElement: mk, documentElement: { scrollHeight: 321 } };
  vm.runInNewContext(script, { window: win, document: doc });
  const init = sent.find((m) => m.method === 'ui/initialize');
  assert.ok(init && init.id, 'pide ui/initialize');
  assert.equal(init.params.protocolVersion, '2026-01-26');
  assert.ok(init.params.appInfo && init.params.appCapabilities);
  assert.match(root.textContent, /Cargando/);
  onMessage({ source: { other: true }, data: { jsonrpc: '2.0', id: init.id, result: {} } });
  assert.ok(!sent.some((m) => m.method === 'ui/notifications/initialized'), 'ignora mensajes que no vienen del host');
  onMessage({ source: parent, data: { jsonrpc: '2.0', id: init.id, result: { protocolVersion: '2026-01-26' } } });
  await new Promise((r) => setTimeout(r, 0));
  assert.ok(sent.some((m) => m.method === 'ui/notifications/initialized'), 'confirma initialized');
  onMessage({ source: parent, data: { jsonrpc: '2.0', method: 'ui/notifications/tool-result', params: {
    content: [{ type: 'text', text: '{}' }],
    structuredContent: { success: true, task: { id: 'US-9', title: '<img src=x onerror=alert(1)>', status: 'en_progreso', dod: '## Q\n- [x] uno\n- [ ] dos',
      budget: { task: { budget_usd: 2, spent_usd: 1, ratio: 0.5, state: 'ok' } }, spec: { version: 1 }, spec_drift: { ok: false, errors: 1, issues: [{ severity: 'error', message: 'cambió el ADR' }] } } },
  } } });
  const text = root.textContent;
  assert.ok(text.includes('US-9 · <img src=x onerror=alert(1)>'), 'el título va como texto plano');
  assert.ok(text.includes('Definition of Done (1/2)'), text);
  assert.ok(text.includes('cambió el ADR'));
  const find = (n, pred) => pred(n) ? n : n.children.map((c) => find(c, pred)).find(Boolean);
  assert.equal(find(root, (n) => n.attrs.role === 'progressbar').attrs['aria-valuenow'], '50');
  assert.ok(sent.some((m) => m.method === 'ui/notifications/size-changed' && m.params.height === 321));
  onMessage({ source: parent, data: { jsonrpc: '2.0', method: 'ui/notifications/tool-result', params: { isError: true, content: [{ type: 'text', text: 'Error: 404' }] } } });
  assert.match(root.textContent, /No se pudo cargar la historia: Error: 404/);
  onMessage({ source: parent, data: { jsonrpc: '2.0', id: 99, method: 'ui/resource-teardown', params: {} } });
  assert.ok(sent.some((m) => m.id === 99 && m.result), 'responde al teardown');
});

test('Vista MCP App: get_task declara _meta.ui.resourceUri y el recurso estático existe', async () => {
  const { McpServer } = await import('../mcp-server/node_modules/@modelcontextprotocol/sdk/dist/esm/server/mcp.js');
  const { registerReadTools } = await import('../mcp-server/dist/tools/read.js');
  const { registerUiAppResource, CARD_VIEW_URI } = await import('../mcp-server/dist/ui-app.js');
  const server = new McpServer({ name: 't', version: '0' });
  const client = { cfg: { toolsets: null }, get: async () => ({}) };
  registerReadTools(server, client);
  registerUiAppResource(server, client);
  const tool = server._registeredTools.get_task;
  assert.deepEqual(tool._meta, { ui: { resourceUri: CARD_VIEW_URI } });
  assert.ok(server._registeredResources[CARD_VIEW_URI], 'el recurso ui://agileforge/card está registrado');
});
