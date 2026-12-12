// Contrato de las mejoras de coordinación: guard de reservas, presupuestos, PR borrador, complejidad y grafo,
// triggers de columna, stream de eventos, cola de QA, trazas OTel, spec con deriva y exportación AGENTS.md / A2A.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { api, action, newTask, VIEW_TOKEN, ROOT, BASE, TOKEN, WEB_PROOF } from './helpers.mjs';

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
  // Un agente solo consulta el proyecto activo; el panel web puede pedir otro (y uno que no existe da 404)
  assert.equal((await api('POST', 'leases/check', { client: 'claude-code', files: [file], project: 'no-existe-xyz' })).status, 409);
  assert.equal((await api('POST', 'leases/check', { client: 'web', files: [file], project: 'no-existe-xyz' })).status, 404);
});

test('Presupuesto: aviso al 80 %, bloqueo del claim al 100 % y el panel puede subirlo', async () => {
  const t = await newTask();
  assert.equal((await api('POST', `tasks/${t.id}/budget`, { client: 'web', budget_usd: 'mucho' })).status, 422);
  assert.equal((await api('POST', `tasks/${t.id}/budget`, { client: 'web', budget_usd: -1 })).status, 422);
  const set = await api('POST', `tasks/${t.id}/budget`, { client: 'web', budget_usd: 1 });
  assert.equal(set.status, 200, set.text);
  assert.equal(set.json.budget.task.budget_usd, 1);

  assert.equal((await api('POST', 'usage', { client: 'web', model: 'm', task_id: t.id, estimated_cost_usd: 0.85 })).status, 201);
  const warn = await api('POST', `tasks/${t.id}/claim`, A);
  assert.equal(warn.status, 200, warn.text);
  assert.match(String(warn.json.budget_warning || ''), /80|85/);
  await api('POST', `tasks/${t.id}/release`, A);
  await action('update_task_status', { task_id: t.id, status: 'backlog', client: 'web' });

  assert.equal((await api('POST', 'usage', { client: 'web', model: 'm', task_id: t.id, estimated_cost_usd: 0.3 })).status, 201);
  const t2 = (await api('GET', `index.php/tasks/${t.id}`)).json.task;
  assert.equal(t2.budget.state, 'exceeded');
  const blocked = await api('POST', `tasks/${t.id}/claim`, B);
  assert.equal(blocked.status, 409, blocked.text);
  assert.equal(blocked.json.reason, 'budget_exceeded');

  assert.equal((await api('POST', `tasks/${t.id}/budget`, { client: 'web', budget_usd: 5 })).status, 200);
  assert.equal((await api('POST', `tasks/${t.id}/claim`, B)).status, 200);
});

test('Presupuesto: un agente no puede ampliarlo ni quitarlo; usage avisa y heartbeat no renueva al agotarse', async () => {
  const t = await newTask();
  const noLock = await api('POST', `tasks/${t.id}/budget`, { ...A, budget_usd: 1 });
  assert.equal(noLock.status, 403, 'sin tener la historia tomada no toca su presupuesto');
  assert.equal(noLock.json.reason, 'budget_lock_required');
  assert.equal((await api('POST', `tasks/${t.id}/claim`, A)).status, 200);
  assert.equal((await api('POST', `tasks/${t.id}/budget`, { ...B, budget_usd: 0.01 })).status, 403, 'otro agente no puede apretar uno ajeno');
  assert.equal((await api('POST', `tasks/${t.id}/budget`, { ...A, budget_usd: 1 })).status, 200, 'sin presupuesto previo el agente puede fijar uno');
  const raise = await api('POST', `tasks/${t.id}/budget`, { ...A, budget_usd: 50 });
  assert.equal(raise.status, 403, raise.text);
  assert.equal(raise.json.reason, 'budget_raise_forbidden');
  assert.equal((await api('POST', `tasks/${t.id}/budget`, { ...A, budget_usd: 0 })).status, 403, 'quitar el tope también es ampliarlo');
  assert.equal((await api('POST', `tasks/${t.id}/budget`, { ...A, budget_usd: 0.9 })).status, 200, 'apretarlo sí');

  const usage = await api('POST', 'usage', { ...A, model: 'm', task_id: t.id, estimated_cost_usd: 0.8 });
  assert.equal(usage.status, 201, usage.text);
  assert.equal(usage.json.budget_exceeded, false);
  assert.match(String(usage.json.budget_warning), /historia al 89 %/);
  assert.equal(usage.json.usage.sprint_id, t.budget?.sprint?.sprint_id ?? usage.json.usage.sprint_id);

  await api('POST', 'usage', { ...A, model: 'm', task_id: t.id, estimated_cost_usd: 0.2 });
  const hb = await api('POST', `tasks/${t.id}/heartbeat`, A);
  assert.equal(hb.status, 409, hb.text);
  assert.equal(hb.json.reason, 'budget_exceeded');
  assert.match(String(hb.json.error), /humano/);
  assert.equal((await api('POST', `tasks/${t.id}/budget`, { client: 'web', budget_usd: 5 })).status, 200, 'el panel sí lo amplía');
  const hb2 = await api('POST', `tasks/${t.id}/heartbeat`, A);
  assert.equal(hb2.status, 200, 'con presupuesto ampliado vuelve a renovar');
});

test('Presupuesto: el servidor calcula el coste con la tabla de precios y cuenta el mayor', async () => {
  const t = await newTask();
  assert.equal((await api('POST', `tasks/${t.id}/claim`, A)).status, 200);
  // Declarar 0 con un millón de tokens de salida de Opus no deja el gasto a 0
  const low = await api('POST', 'usage', { ...A, model: 'claude-opus-5-5', task_id: t.id, input_tokens: 0, output_tokens: 1000000, estimated_cost_usd: 0 });
  assert.equal(low.status, 201, low.text);
  assert.equal(low.json.usage.cost_source, 'computed');
  assert.ok(low.json.usage.estimated_cost_usd > 1, low.text);
  // Si el declarado es mayor, cuenta el declarado
  const high = await api('POST', 'usage', { ...A, model: 'claude-haiku-5-5', task_id: t.id, input_tokens: 10, output_tokens: 10, estimated_cost_usd: 2 });
  assert.equal(high.json.usage.cost_source, 'declared');
  assert.equal(high.json.usage.estimated_cost_usd, 2);
  // Modelo desconocido: solo el declarado
  const unknown = await api('POST', 'usage', { ...A, model: 'modelo-local', task_id: t.id, output_tokens: 1000000, estimated_cost_usd: 0.01 });
  assert.equal(unknown.json.usage.computed_cost_usd, 0);
  assert.equal(unknown.json.usage.estimated_cost_usd, 0.01);
  // Sin lock no se carga gasto a la historia
  await action('update_task_status', { task_id: t.id, status: 'backlog', client: 'web' });
  const free = await api('POST', 'usage', { ...A, model: 'm', task_id: t.id, estimated_cost_usd: 0.1 });
  assert.equal(free.status, 403, free.text);
  assert.match(free.json.error, /no está tomada/);
});

test('Presupuesto de sprint: bloquea tomas al agotarse y solo el panel lo amplía', async () => {
  const t = await newTask();
  const before = (await api('GET', `index.php/tasks/${t.id}`)).json.task.budget;
  const spent = Number(before.sprint.spent_usd || 0);
  try {
    const set = await api('POST', 'sprint/budget', { ...A, budget_usd: Number((spent + 0.01).toFixed(2)) + 0.01 });
    assert.equal(set.status, 200, set.text);
    assert.equal((await api('POST', 'usage', { client: 'web', model: 'm', task_id: t.id, estimated_cost_usd: 0.05 })).status, 201);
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

test('Presupuesto: usage valida rangos y no deja cargar gasto a la historia de otro agente', async () => {
  const t = await newTask({ priority: 'critica' });
  for (const bad of [
    { model: '' },
    { model: 'm', estimated_cost_usd: -1 },
    { model: 'm', estimated_cost_usd: 1e6 },
    { model: 'm', estimated_cost_usd: '5' },
    { model: 'm', input_tokens: 1e9 },
    { model: 'm', output_tokens: 1.5 },
  ]) {
    const r = await api('POST', 'usage', { ...A, task_id: t.id, ...bad });
    assert.equal(r.status, 422, `${JSON.stringify(bad)} -> ${r.text}`);
  }
  assert.equal((await api('POST', 'usage', { ...A, model: 'm', task_id: 'no-existe-xyz', estimated_cost_usd: 0.1 })).status, 404);

  assert.equal((await api('POST', `tasks/${t.id}/claim`, A)).status, 200);
  const foreign = await api('POST', 'usage', { ...B, model: 'm', task_id: t.id, estimated_cost_usd: 0.1 });
  assert.equal(foreign.status, 403, foreign.text);
  assert.equal((await api('POST', 'usage', { ...A, model: 'm', task_id: t.id, estimated_cost_usd: 0.1 })).status, 201);
  assert.equal((await api('POST', 'usage', { client: 'web', model: 'm', task_id: t.id, estimated_cost_usd: 0.01 })).status, 201, 'el panel registra uso en cualquier historia');

  const badEvidence = await api('POST', `tasks/${t.id}/submit-review`, { ...A, evidence: { ...EVIDENCE, usage: { model: 'm', estimated_cost_usd: 5000 } } });
  assert.equal(badEvidence.status, 422, badEvidence.text);
  assert.match(badEvidence.json.error, /evidence\.usage/);

  // Con el presupuesto agotado, next no la propone (claim daría 409)
  await api('POST', `tasks/${t.id}/release`, A);
  await action('update_task_status', { task_id: t.id, status: 'backlog', client: 'web' });
  assert.equal((await api('POST', `tasks/${t.id}/budget`, { client: 'web', budget_usd: 0.05 })).status, 200);
  const next = await api('GET', `index.php/tasks/next?role=${ROLE}`);
  assert.equal(next.status, 200, next.text);
  assert.notEqual(next.json.task?.id, t.id, 'una historia con el presupuesto agotado no se propone');
  assert.equal(typeof next.json.budget_blocked_count, 'number');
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

test('PRD: profundidad real del grafo, proyecto activo, reapertura que rebloquea y borrado que limpia dependencias', async () => {
  const lastId = async () => {
    const t = await (await fetch(`${BASE}/api/stream?after=0`, { headers: { Authorization: `Bearer ${VIEW_TOKEN}` } })).text();
    return Math.max(0, ...[...t.matchAll(/^id: (\d+)$/gm)].map((m) => Number(m[1])));
  };
  const streamAfter = async (id) => (await fetch(`${BASE}/api/stream?after=${id}`, { headers: { Authorization: `Bearer ${TOKEN}` } })).text();

  // Cadena externa pendiente de 2 niveles (x0 <- x1): una historia nueva sobre x1 va a la oleada 2, no a la 1
  const chain = await api('POST', 'tasks/batch', { client: 'web', tasks: [
    { title: 'Cadena raíz', assigned_to: ROLE, story_points: 1 },
    { title: 'Cadena hija', assigned_to: ROLE, story_points: 1, depends_on: ['#0'] },
  ] });
  assert.equal(chain.status, 201, chain.text);
  const [x0, x1] = chain.json.tasks;
  const deep = await api('POST', 'tasks/batch', { client: 'web', tasks: [
    { title: 'Sobre la cadena', assigned_to: ROLE, story_points: 1, depends_on: [x1.id] },
    { title: 'Independiente', assigned_to: ROLE, story_points: 1 },
  ] });
  assert.equal(deep.status, 201, deep.text);
  const [d0, d1] = deep.json.tasks;
  assert.deepEqual(deep.json.graph.waves, [[d1.id], [d0.id]]);
  assert.equal(deep.json.graph.critical_path_length, 3, 'x0 y x1 pendientes suman dos oleadas previas');

  // Un agente no planifica en otro proyecto: 409 y nada creado
  const other = await api('POST', 'tasks/batch', { project_id: 'proyecto-ajeno-xyz', tasks: [{ title: 'Fuera del proyecto activo', assigned_to: ROLE, story_points: 1 }] });
  assert.equal(other.status, 409, other.text);
  const otherItem = await api('POST', 'tasks/batch', { tasks: [{ title: 'Item fuera de proyecto', assigned_to: ROLE, story_points: 1, project_id: 'proyecto-ajeno-xyz' }] });
  assert.equal(otherItem.status, 409, otherItem.text);

  // Completar x0 desbloquea x1; repetir el mismo estado no vuelve a disparar; reabrir x0 rebloquea a x1
  const done = await action('update_task_status', { task_id: x0.id, status: 'completada', client: 'web' });
  assert.ok((done.json.unblocked || []).includes(x1.id), done.text);
  const again = await action('update_task_status', { task_id: x0.id, status: 'completada', client: 'web' });
  assert.equal(again.status, 200, again.text);
  assert.deepEqual(again.json.unblocked || [], [], 'mismo estado: sin desbloqueos dobles');
  const mark = await lastId();
  const reopen = await action('update_task_status', { task_id: x0.id, status: 'backlog', client: 'web' });
  assert.equal(reopen.status, 200, reopen.text);
  const s1 = await streamAfter(mark);
  assert.match(s1, /reblocked/, 'la dependiente debe recibir el aviso reblocked');
  assert.ok(s1.includes(x1.id));
  assert.equal((await api('GET', `index.php/tasks/${x1.id}`)).json.task.blocked_by.length, 1);

  // Borrar x1 la quita de las dependencias de d0, que queda libre
  const mark2 = await lastId();
  const del = await action('delete_task', { task_id: x1.id, client: 'web', confirm: true });
  assert.equal(del.status, 200, del.text);
  const td0 = (await api('GET', `index.php/tasks/${d0.id}`)).json.task;
  assert.deepEqual(td0.depends_on, []);
  assert.equal(td0.blocked_by.length, 0);
  const s2 = await streamAfter(mark2);
  assert.match(s2, /dependency_removed/);
});

test('PRD: batch_key hace el import idempotente, valida el formato y no se cruza entre proyectos', async () => {
  const key = 'prd-' + hex(12);
  const body = { client: 'web', batch_key: key, tasks: [
    { title: 'Idempotente A', assigned_to: ROLE, story_points: 1 },
    { title: 'Idempotente B', assigned_to: ROLE, story_points: 2, depends_on: ['#0'] },
  ] };
  const first = await api('POST', 'tasks/batch', body);
  assert.equal(first.status, 201, first.text);
  assert.equal(first.json.replayed, false);
  assert.equal(first.json.batch_key, key);
  // Reintento (respuesta perdida): mismo lote, 200, replayed y ninguna historia nueva
  const retry = await api('POST', 'tasks/batch', body);
  assert.equal(retry.status, 200, retry.text);
  assert.equal(retry.json.replayed, true);
  assert.deepEqual(retry.json.tasks.map((t) => t.id), first.json.tasks.map((t) => t.id));
  assert.deepEqual(retry.json.graph.waves, first.json.graph.waves);
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(process.env.AGILEFORGE_DB_PATH);
  const n = db.prepare("SELECT COUNT(*) AS n FROM tasks WHERE title IN ('Idempotente A', 'Idempotente B')").get().n;
  db.close();
  assert.equal(Number(n), 2, 'el reintento no debe duplicar historias');
  // Formato inválido: 422 sin crear nada
  const bad = await api('POST', 'tasks/batch', { ...body, batch_key: 'con espacios y /' });
  assert.equal(bad.status, 422, bad.text);
  // Sin batch_key el comportamiento de siempre: 201 y sin campo replayed
  const plain = await api('POST', 'tasks/batch', { client: 'web', tasks: [{ title: 'Sin clave', assigned_to: ROLE, story_points: 1 }] });
  assert.equal(plain.status, 201, plain.text);
  assert.equal(plain.json.replayed, undefined);
  // La misma clave en otro proyecto es un choque, no un reintento
  const projects = (await action('list_projects')).json?.projects || [];
  const home = (projects.find((p) => Number(p.active) === 1) || {}).id || 'default';
  const p2 = await action('create_project', { name: 'Batch ajeno ' + Date.now(), path: ROOT, client: 'web' });
  assert.equal(p2.status, 200, p2.text);
  assert.equal((await action('switch_project', { project_id: home })).status, 200);
  const cross = await api('POST', 'tasks/batch', { ...body, project_id: p2.json.project_id });
  assert.equal(cross.status, 409, cross.text);
});

test('PRD: depends_on editable valida existencia, rechaza autodependencia y ciclos y avisa del bloqueo', async () => {
  const r = await api('POST', 'tasks/batch', { client: 'web', tasks: [
    { title: 'Ciclo raíz', assigned_to: ROLE, story_points: 1 },
    { title: 'Ciclo medio', assigned_to: ROLE, story_points: 1, depends_on: ['#0'] },
    { title: 'Ciclo libre', assigned_to: ROLE, story_points: 1 },
  ] });
  assert.equal(r.status, 201, r.text);
  const [c0, c1, free] = r.json.tasks;
  const edit = (id, deps, extra = {}) => action('update_task', { task_id: id, fields: { depends_on: deps }, client: 'web', ...extra });

  assert.equal((await edit(c0.id, [c0.id])).status, 422, 'autodependencia');
  const cyc = await edit(c0.id, [c1.id]);
  assert.equal(cyc.status, 422, cyc.text);
  assert.match(cyc.json.error, /Ciclo de dependencias/);
  assert.equal((await edit(free.id, ['NO-EXISTE-XYZ'])).status, 422, 'dependencia inexistente');
  assert.equal((await edit(free.id, 'no-es-lista')).status, 422, 'tipo inválido');

  // Añadir una dependencia pendiente bloquea la historia libre y lo anuncia; quitarla la desbloquea
  const before = (await (await fetch(`${BASE}/api/stream?after=0`, { headers: { Authorization: `Bearer ${VIEW_TOKEN}` } })).text());
  const mark = Math.max(0, ...[...before.matchAll(/^id: (\d+)$/gm)].map((m) => Number(m[1])));
  const add = await edit(free.id, [c1.id]);
  assert.equal(add.status, 200, add.text);
  assert.deepEqual(add.json.task.depends_on, [c1.id]);
  assert.equal(add.json.task.blocked_by.length, 1);
  const cleared = await edit(free.id, []);
  assert.equal(cleared.status, 200, cleared.text);
  assert.deepEqual(cleared.json.task.depends_on, []);
  const s = await (await fetch(`${BASE}/api/stream?after=${mark}`, { headers: { Authorization: `Bearer ${TOKEN}` } })).text();
  assert.match(s, /reblocked/);
  assert.match(s, /unblocked/);
  assert.match(s, /dependencies_edited/);

  // Historia tomada por otro agente: no se le cambian las dependencias por debajo
  const t = await newTask();
  assert.equal((await api('POST', `tasks/${t.id}/claim`, A)).status, 200);
  const foreign = await action('update_task', { task_id: t.id, fields: { depends_on: [c0.id] }, client: 'gemini-cli', role: 'frontend_master' });
  assert.notEqual(foreign.status, 200, foreign.text);
  assert.deepEqual((await api('GET', `index.php/tasks/${t.id}`)).json.task.depends_on, []);
  await action('update_task_status', { task_id: t.id, status: 'backlog', client: 'web' });
});

test('Tiempo real: borrar una historia desde el panel llega al stream y la cola QA sigue el orden de entrega', async () => {
  const before = await (await fetch(`${BASE}/api/stream?after=0`, { headers: { Authorization: `Bearer ${VIEW_TOKEN}` } })).text();
  const mark = Math.max(0, ...[...before.matchAll(/^id: (\d+)$/gm)].map((m) => Number(m[1])));
  const gone = await newTask();
  const del = await action('delete_task', { task_id: gone.id, client: 'web', confirm: true });
  assert.equal(del.status, 200, del.text);
  const s = await (await fetch(`${BASE}/api/stream?after=${mark}`, { headers: { Authorization: `Bearer ${TOKEN}` } })).text();
  assert.match(s, /"deleted"|deleted/);
  assert.ok(s.includes(gone.id), 'el evento de borrado debe llevar el id de la historia');

  // Orden por momento de entrega, no por la última edición: editar la primera no la manda al final
  const first = await newTask();
  await action('claim_task', { task_id: first.id, role_key: ROLE });
  await action('submit_for_review', { task_id: first.id, role_key: ROLE, evidence: EVIDENCE });
  await new Promise((res) => setTimeout(res, 1100));
  const second = await newTask();
  await action('claim_task', { task_id: second.id, role_key: ROLE });
  await action('submit_for_review', { task_id: second.id, role_key: ROLE, evidence: EVIDENCE });
  // Simula una edición posterior de la primera (comentario, cambio de prioridad...)
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(process.env.AGILEFORGE_DB_PATH);
  db.prepare("UPDATE tasks SET updated_at = datetime('now', '+1 minute') WHERE id = ?").run(first.id);
  db.close();
  const q = (await api('GET', 'review-queue?limit=100', undefined, VIEW_TOKEN)).json.queue.map((x) => x.id);
  assert.ok(q.indexOf(first.id) < q.indexOf(second.id), 'la entregada antes va antes aunque se haya editado después');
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
    assert.equal(r.status, 200, `${qs} -> ${r.status}`);
    const text = await r.text();
    // Solo los ids de eventos del tablero: el "id:" inicial sin datos es el punto de partida, no un evento
    return { text, ids: [...text.matchAll(/^id: (\d+)\nevent: board$/gm)].map((m) => Number(m[1])) };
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
  // Otro proyecto: solo el panel web (con su prueba); un token de vista o un agente reciben 409
  const denied = await fetch(`${BASE}/api/stream?project=${encodeURIComponent(p2Id)}&after=${baseline}`, { headers: { Authorization: `Bearer ${VIEW_TOKEN}` } });
  assert.equal(denied.status, 409);
  await denied.body?.cancel();
  const foreign = await sse(`?project=${encodeURIComponent(p2Id)}&after=${baseline}`, { Authorization: `Bearer ${TOKEN}`, 'X-AgileForge-Web-Proof': WEB_PROOF });
  assert.ok(foreign.text.includes(otherId), 'el stream del otro proyecto debe tener su evento');
  assert.ok(!foreign.text.includes(t.id), 'el stream del otro proyecto no debe ver historias del proyecto por defecto');
  const missing = await fetch(`${BASE}/api/stream?project=no-existe-xyz`, { headers: { Authorization: `Bearer ${TOKEN}`, 'X-AgileForge-Web-Proof': WEB_PROOF } });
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

test('Trazas OTel: lote de más de 200 rechazado entero y wall_ms sumado por trace (sin contar huecos entre sesiones)', async () => {
  const t = await newTask();
  const now = BigInt(Date.now()) * 1000000n;
  const mk = (trace, start, ms) => ({ trace_id: trace, span_id: hex(16), task_id: t.id, name: 'execute_tool get_task', start_ns: String(start), end_ns: String(start + BigInt(ms) * 1000000n), status: 'ok', attributes: { 'gen_ai.tool.name': 'get_task', 'mcp.method.name': 'tools/call' } });
  const trace = hex(32);
  const big = Array.from({ length: 201 }, () => mk(trace, now, 1));
  const r = await api('POST', 'spans', { client: 'claude-code', spans: big });
  assert.equal(r.status, 422, r.text);
  assert.equal((await api('GET', `tasks/${t.id}/trace`, undefined, VIEW_TOKEN)).json.summary.spans, 0, 'nada se guardó');
  // Dos sesiones de 5 ms separadas por una hora: wall_ms ≈ 10, no 3 600 000
  const t2 = hex(32);
  const ok = await api('POST', 'spans', { client: 'claude-code', spans: [mk(trace, now, 5), mk(t2, now + 3600000000000n, 5)] });
  assert.equal(ok.status, 201, ok.text);
  const g = await api('GET', `tasks/${t.id}/trace`, undefined, VIEW_TOKEN);
  assert.equal(g.json.summary.wall_ms, 10, g.text);
});

test('Trazas OTel: raíz invoke_agent con upsert, spans de otro proyecto descartados y borrado en cascada', async () => {
  const t = await newTask();
  const trace = hex(32);
  const root = hex(16);
  const now = BigInt(Date.now()) * 1000000n;
  const rootSpan = (end) => ({ trace_id: trace, span_id: root, task_id: t.id, name: 'invoke_agent agileforge', start_ns: String(now), end_ns: String(end), status: 'ok', attributes: { 'gen_ai.operation.name': 'invoke_agent' } });
  const child = { trace_id: trace, span_id: hex(16), parent_span_id: root, task_id: t.id, name: 'execute_tool get_task', start_ns: String(now), end_ns: String(now + 2000000n), status: 'ok', attributes: { 'gen_ai.operation.name': 'execute_tool', 'gen_ai.tool.name': 'get_task', 'mcp.method.name': 'tools/call' } };
  assert.equal((await api('POST', 'spans', { client: 'claude-code', spans: [rootSpan(now + 2000000n), child] })).status, 201);
  // Reenvío del raíz con el fin alargado: se actualiza, no se duplica
  const again = await api('POST', 'spans', { client: 'claude-code', spans: [rootSpan(now + 7000000n)] });
  assert.equal(again.status, 201, again.text);
  // Sin task_id o con uno imposible: ese span se omite, pero no tumba el resto del lote
  const noTask = { ...child, span_id: hex(16) };
  delete noTask.task_id;
  const mixed = await api('POST', 'spans', { client: 'claude-code', spans: [noTask, { ...child, span_id: hex(16), task_id: 'x'.repeat(65) }, { ...child, span_id: hex(16), task_id: 'HU 1;drop' }, child] });
  assert.equal(mixed.status, 201, mixed.text);
  assert.equal(mixed.json.recorded, 1);
  assert.equal(mixed.json.skipped, 3);
  const allBad = await api('POST', 'spans', { client: 'claude-code', spans: [noTask] });
  assert.equal(allBad.json.recorded, 0);
  assert.equal(allBad.json.skipped, 1);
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
  const c = spans.find((s) => s.spanId === child.span_id);
  assert.equal(c.parentSpanId, root);
  assert.equal(c.kind, 2, 'tools/call lo atiende el servidor MCP: SERVER');
  assert.deepEqual(c.status, { code: 0 }, 'éxito = UNSET según la especificación OTel');
  assert.equal(g.json.summary.truncated, false);
  assert.equal(g.json.summary.exported, 2);
  assert.ok(g.json.summary.wall_ms >= 6, 'wall_ms cubre del inicio del raíz a su fin alargado');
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

test('ToolTracer: trace nuevo tras 30 min sin llamadas, reintento acotado y gen_ai.tool.call.id', async () => {
  const { ToolTracer, TRACE_IDLE_MS, MAX_TRIES, instrumentTools } = await import(pathToFileURL(path.join(ROOT, 'mcp-server', 'dist', 'tools', 'spans.js')).href);
  let clock = 1_000_000;
  let fail = 0;
  const posts = [];
  const client = { cfg: { client: 'claude-code' }, post: async (p, body) => { if (fail > 0) { fail--; throw new Error('panel caído'); } posts.push(body); return {}; } };
  const tracer = new ToolTracer(client, 'backend_architect', () => clock);
  const ns = () => (BigInt(clock) * 1000000n).toString();
  tracer.record('get_task', 'HU-1', ns(), false, 'req-7');
  await tracer.flush();
  const first = posts[0].spans;
  assert.equal(first[1].attributes['gen_ai.tool.call.id'], 'req-7');
  assert.equal(first[0].name, 'invoke_agent backend_architect');

  // Otra llamada dentro de la ventana: mismo trace
  clock += TRACE_IDLE_MS - 1;
  tracer.record('heartbeat_task', 'HU-1', ns(), false);
  await tracer.flush();
  assert.equal(posts[1].spans[1].trace_id, first[0].trace_id);
  assert.equal(posts[1].spans[1].attributes['gen_ai.tool.call.id'], posts[1].spans[1].span_id, 'sin requestId usa el span_id');

  // Pasada la inactividad: trace y raíz nuevos
  clock += TRACE_IDLE_MS + 1;
  tracer.record('get_task', 'HU-1', ns(), false);
  await tracer.flush();
  const rotated = posts[2].spans;
  assert.notEqual(rotated[0].trace_id, first[0].trace_id);
  assert.equal(rotated[1].parent_span_id, rotated[0].span_id);

  // Panel caído: el hijo se reintenta y llega cuando vuelve; tras MAX_TRIES fallos se descarta
  fail = 1;
  tracer.record('claim_task', 'HU-1', ns(), false);
  await tracer.flush();
  assert.equal(posts.length, 3, 'el primer envío falló');
  await tracer.flush();
  assert.equal(posts.length, 4);
  assert.ok(posts[3].spans.some((s) => s.attributes['gen_ai.tool.name'] === 'claim_task'), 'reintentado tras el fallo');
  fail = MAX_TRIES;
  tracer.record('add_comment', 'HU-1', ns(), false);
  for (let i = 0; i < MAX_TRIES; i++) await tracer.flush();
  await tracer.flush();
  assert.ok(!posts.slice(4).some((b) => b.spans.some((s) => s.attributes['gen_ai.tool.name'] === 'add_comment')));
  assert.ok(tracer.dropped >= 1);

  // instrumentTools pasa el requestId del SDK como gen_ai.tool.call.id
  const registered = {};
  const server = { registerTool: (name, cfg, h) => { registered[name] = h; } };
  instrumentTools(server, tracer);
  server.registerTool('claim_task', {}, async () => ({ content: [] }));
  await registered.claim_task({ task_id: 'HU-2' }, { requestId: 42 });
  await tracer.flush();
  const last = posts[posts.length - 1].spans.find((s) => s.task_id === 'HU-2' && s.parent_span_id);
  assert.equal(last.attributes['gen_ai.tool.call.id'], '42');

  // Un task_id que el panel rechazaría no se traza (perdería el lote entero)
  const before = posts.length;
  await registered.claim_task({ task_id: 'x'.repeat(65) }, {});
  await registered.claim_task({ task_id: 'HU 2' }, {});
  await tracer.flush();
  assert.equal(posts.length, before, 'ids inválidos no generan spans');

  // Los traces inactivos ya enviados se olvidan: el mapa no crece sin límite
  assert.ok(tracer.liveTraces >= 1);
  clock += TRACE_IDLE_MS + 1;
  await tracer.flush();
  assert.equal(tracer.liveTraces, 0);
});

test('ToolTracer: al reintentar tras un fallo, los spans conservan su orden', async () => {
  const { ToolTracer } = await import(pathToFileURL(path.join(ROOT, 'mcp-server', 'dist', 'tools', 'spans.js')).href);
  let fail = 1;
  const posts = [];
  const client = { cfg: { client: 'claude-code' }, post: async (p, body) => { if (fail > 0) { fail--; throw new Error('503'); } posts.push(body); return {}; } };
  const tracer = new ToolTracer(client, 'backend_architect');
  for (const tool of ['a_tool', 'b_tool', 'c_tool']) tracer.record(tool, 'HU-9', String(process.hrtime.bigint()), false);
  await tracer.flush();
  await tracer.flush();
  const names = posts[0].spans.filter((s) => s.parent_span_id).map((s) => s.attributes['gen_ai.tool.name']);
  assert.deepEqual(names, ['a_tool', 'b_tool', 'c_tool']);
});

test('ToolTracer: sesiones MCP separadas, jsonrpc.request.id, transporte, tope de 200 por POST y 4xx sin reintento', async () => {
  const { ToolTracer, MAX_POST, instrumentTools, SKIP, nowNs } = await import(pathToFileURL(path.join(ROOT, 'mcp-server', 'dist', 'tools', 'spans.js')).href);
  const { ApiError } = await import(pathToFileURL(path.join(ROOT, 'mcp-server', 'dist', 'client.js')).href);
  assert.equal(MAX_POST, 200);
  // Reloj de alta resolución: dos marcas seguidas nunca retroceden
  const n1 = BigInt(nowNs()); const n2 = BigInt(nowNs());
  assert.ok(n2 >= n1 && n1 > BigInt(Date.now() - 1000) * 1000000n);

  let reject = null;
  const posts = [];
  const client = { cfg: { client: 'claude-code' }, post: async (p, body) => { if (reject) { const e = reject; reject = null; throw e; } posts.push(body); return {}; } };
  const tracer = new ToolTracer(client, 'backend_architect', Date.now, 'tcp');
  const registered = {};
  const server = { registerTool: (name, cfg, h) => { registered[name] = h; } };
  instrumentTools(server, tracer);
  server.registerTool('claim_task', {}, async () => ({ content: [] }));
  server.registerTool('get_task', {}, async () => ({ content: [] }));
  await registered.claim_task({ task_id: 'HU-9' }, { requestId: 7, sessionId: 'ses-A' });
  await registered.claim_task({ task_id: 'HU-9' }, { requestId: 'r8', sessionId: 'ses-B' });
  // Efecto observador: leer la historia o su traza no genera spans
  await registered.get_task({ task_id: 'HU-9' }, { requestId: 9, sessionId: 'ses-A' });
  assert.ok(SKIP.has('get_task') && SKIP.has('get_task_trace') && SKIP.has('record_spans'));
  await tracer.flush();
  const sp = posts[0].spans;
  const roots = sp.filter((s) => !s.parent_span_id);
  const kids = sp.filter((s) => s.parent_span_id);
  assert.equal(roots.length, 2, 'un raíz por sesión MCP');
  assert.notEqual(roots[0].trace_id, roots[1].trace_id);
  assert.equal(kids.length, 2, 'get_task no se traza');
  const a = kids.find((s) => s.attributes['mcp.session.id'] === 'ses-A');
  const b = kids.find((s) => s.attributes['mcp.session.id'] === 'ses-B');
  assert.equal(a.attributes['jsonrpc.request.id'], '7');
  assert.equal(b.attributes['jsonrpc.request.id'], 'r8');
  assert.equal(a.attributes['network.transport'], 'tcp');
  assert.equal(a.trace_id, roots.find((r) => r.attributes['mcp.session.id'] === 'ses-A').trace_id);

  // Tope: 300 sesiones con un hijo cada una nunca pasan de 200 spans por POST
  posts.length = 0;
  // A partir de 50 en cola el propio record lanza envíos en segundo plano
  for (let i = 0; i < 300; i++) tracer.record('claim_task', 'HU-9', nowNs(), false, String(i), `ses-${i}`);
  for (let i = 0; i < 20; i++) { await new Promise((r) => setTimeout(r, 5)); await tracer.flush(); }
  assert.ok(posts.length >= 4, `se repartió en varios lotes (${posts.length})`);
  assert.ok(posts.every((p) => p.spans.length <= MAX_POST), posts.map((p) => p.spans.length).join(','));
  assert.equal(posts.flatMap((p) => p.spans).filter((s) => s.parent_span_id).length, 300, 'todos los hijos llegan');

  // 4xx: se descarta sin reintento; 5xx: se reintenta
  posts.length = 0;
  const dropped = tracer.dropped;
  tracer.record('claim_task', 'HU-9', nowNs(), false, 'x1', 'ses-A');
  reject = new ApiError('historia de otro proyecto', 422);
  await tracer.flush();
  await tracer.flush();
  assert.ok(tracer.dropped > dropped);
  assert.ok(!posts.some((p) => p.spans.some((s) => s.attributes['jsonrpc.request.id'] === 'x1')), 'el 422 no se reintenta');
  tracer.record('claim_task', 'HU-9', nowNs(), false, 'x2', 'ses-A');
  reject = new ApiError('panel caído', 503);
  await tracer.flush();
  await tracer.flush();
  assert.ok(posts.some((p) => p.spans.some((s) => s.attributes['jsonrpc.request.id'] === 'x2')), 'el 503 sí se reintenta');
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
  const changed = after.spec_drift.issues.find((i) => i.type === 'spec_changed_after_plan')?.changed;
  assert.ok(changed?.requirements, 'la deriva dice qué campo cambió frente al plan aprobado');
  assert.deepEqual(changed.tasks?.removed, ['tabla', 'endpoint']);
});

test('Spec: solo el agente con el lock la edita, reenvío idéntico no versiona, tipos validados y plan sin spec también deriva', async () => {
  const t = await newTask();
  assert.equal((await action('claim_task', { task_id: t.id, ...A })).status, 200);
  const foreign = await api('POST', `tasks/${t.id}/spec`, { ...B, requirements: 'R1: intruso' });
  assert.equal(foreign.status, 403, foreign.text);
  assert.equal((await api('POST', `tasks/${t.id}/spec`, { ...A, requirements: 123 })).status, 422);
  assert.equal((await api('POST', `tasks/${t.id}/spec`, { ...A, requirements: 'R1', tasks: [42] })).status, 422);
  assert.equal((await api('POST', `tasks/${t.id}/spec`, { ...A, requirements: 'R1', decision_ids: [7] })).status, 422);
  assert.equal((await api('POST', `tasks/${t.id}/spec`, { ...A, requirements: 'R1', tasks: 'no-lista' })).status, 422);

  // Plan aprobado sin spec: añadir una después es deriva (antes pasaba desapercibido)
  assert.equal((await api('POST', `tasks/${t.id}/plan`, { ...A, summary: 'Plan sin spec previa', steps: ['uno'] })).status, 200);
  assert.equal((await api('POST', `tasks/${t.id}/plan/approve`, { decision: 'approve', reviewer_role: 'qa_security_guard', client: 'web' })).status, 200);
  const first = await api('POST', `tasks/${t.id}/spec`, { ...A, requirements: 'R1: exportar CSV', tasks: ['csv'] });
  assert.equal(first.status, 200, first.text);
  assert.ok(first.json.drift.issues.some((i) => i.type === 'spec_changed_after_plan'), JSON.stringify(first.json.drift));
  const again = await api('POST', `tasks/${t.id}/spec`, { ...A, requirements: 'R1: exportar CSV', tasks: ['csv'] });
  assert.equal(again.json.unchanged, true);
  assert.equal(again.json.spec.version, first.json.spec.version, 'mismo contenido no sube la versión');
  assert.equal((await api('POST', `tasks/${t.id}/spec-task`, { ...B, index: 0, done: true })).status, 403);
  assert.equal((await api('POST', `tasks/${t.id}/spec-task`, { ...A, index: 0, done: true })).status, 200);

  // ADR propuesta (no aceptada) avisa sin bloquear
  const code = `ADR-P${hex(6)}`;
  assert.equal((await api('POST', 'decisions', { id: code, title: 'Formato CSV', decision: 'RFC 4180', status: 'proposed' })).status, 201);
  const prop = await api('POST', `tasks/${t.id}/spec`, { ...A, requirements: 'R1: exportar CSV', tasks: ['csv'], decision_ids: [code] });
  assert.ok(prop.json.drift.issues.some((i) => i.type === 'decision_not_accepted' && i.severity === 'warning'), JSON.stringify(prop.json.drift));
  // Ajustar la spec reenviando los mismos títulos no borra el avance marcado
  assert.equal(prop.json.spec.tasks[0].done, true, JSON.stringify(prop.json.spec));
  const redesign = await api('POST', `tasks/${t.id}/spec`, { ...A, requirements: 'R1: exportar CSV', design: 'Streaming por filas', tasks: ['csv', 'tests'], decision_ids: [code] });
  assert.deepEqual(redesign.json.spec.tasks.map((x) => x.done), [true, false]);
  const undo = await api('POST', `tasks/${t.id}/spec`, { ...A, requirements: 'R1: exportar CSV', design: 'Streaming', tasks: [{ title: 'csv', done: false }, 'tests'], decision_ids: [code] });
  assert.equal(undo.json.spec.tasks[0].done, false, 'done explícito manda');

  // Historia completada: un agente ya no reescribe su spec (registro auditado)
  assert.equal((await action('update_task_status', { task_id: t.id, status: 'completada', client: 'web' })).status, 200);
  const late = await api('POST', `tasks/${t.id}/spec`, { ...A, requirements: 'R1: reescrita tras el cierre' });
  assert.equal(late.status, 409, late.text);
  assert.equal((await api('POST', `tasks/${t.id}/spec-task`, { ...A, index: 0, done: true })).status, 409);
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
  // En revisión el agente ya no puede reescribir la spec para borrar la deriva
  const late = await api('POST', `tasks/${t.id}/spec`, { requirements: 'R1: cobrar (reescrito)' });
  assert.equal(late.status, 409, late.text);
  // QA tampoco aprueba con deriva sin dejar por escrito por qué la acepta
  const noNote = await action('review_task', { task_id: t.id, decision: 'approve', checklist: ['DoD verificada'], reviewer_role: 'qa_security_guard', verification: VERIFICATION });
  assert.equal(noNote.status, 409, noNote.text);
  assert.equal(noNote.json.reason, 'spec_drift');
  await new Promise((r) => setTimeout(r, 2100));
  const withNote = await action('review_task', { task_id: t.id, decision: 'approve', checklist: ['DoD verificada'], reviewer_role: 'qa_security_guard', verification: { ...VERIFICATION, drift_note: 'ADR derogada a propósito; la nueva se registra en el sprint.' } });
  assert.equal(withNote.status, 200, withNote.text);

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

test('Spec ligada a ADR: estados canónicos, aviso al cambiar la ADR y al tomar la historia, validaciones', async () => {
  const code = `ADR-S${hex(6)}`;
  // Estado desconocido: 422; alias en español: se normaliza
  assert.equal((await api('POST', 'decisions', { id: code, title: 'Caché', decision: 'Redis', status: 'quizas' })).status, 422);
  assert.equal((await api('POST', 'decisions', { id: code, title: 'Caché', decision: 'Redis', status: ['accepted'] })).status, 422);
  const alias = await api('POST', 'decisions', { id: code, title: 'Caché', decision: 'Redis', status: 'aceptada' });
  assert.equal(alias.status, 201, alias.text);
  assert.equal(alias.json.decision.status, 'accepted');
  assert.deepEqual(alias.json.spec_drift_tasks, []);

  const t = await newTask();
  const s = await api('POST', `tasks/${t.id}/spec`, { client: 'web', requirements: 'R1: cachear', tasks: ['a', 'b'], decision_ids: [code] });
  assert.equal(s.status, 200, s.text);
  assert.equal(s.json.drift.ok, true, JSON.stringify(s.json.drift));
  const hash = s.json.drift.spec_hash;

  // Pasar la ADR a rejected avisa a la historia abierta que la cita
  const rej = await api('POST', 'decisions', { id: code, title: 'Caché', decision: 'Redis', status: 'rejected' });
  assert.equal(rej.status, 201, rej.text);
  assert.deepEqual(rej.json.spec_drift_tasks, [t.id]);
  const evs = (await api('GET', 'events?limit=100')).json.events;
  const ev = evs.find((e) => String(e.task_id) === String(t.id) && (e.event_type ?? e.type) === 'spec_drift_detected');
  assert.ok(ev, 'evento spec_drift_detected en la actividad');
  // Repetir el mismo estado no vuelve a avisar
  assert.deepEqual((await api('POST', 'decisions', { id: code, title: 'Caché', decision: 'Redis', status: 'rechazada' })).json.spec_drift_tasks, []);

  const drift = (await api('GET', `index.php/tasks/${t.id}`)).json.task.spec_drift;
  assert.ok(drift.issues.some((i) => i.type === 'decision_not_current' && i.status === 'rejected'), JSON.stringify(drift));

  // Tomar la historia devuelve la deriva
  const claim = await api('POST', `tasks/${t.id}/claim`, A);
  assert.equal(claim.status, 200, claim.text);
  assert.equal(claim.json.spec_drift?.ok, false, claim.text);

  // Marcar una tarea de la spec no cambia el hash
  const done = await api('POST', `tasks/${t.id}/spec-task`, { ...A, index: 0, done: true });
  assert.equal(done.status, 200, done.text);
  assert.equal((await api('GET', `index.php/tasks/${t.id}`)).json.task.spec_drift.spec_hash, hash);

  // acknowledge_drift que no es texto: 422
  const bad = await action('submit_for_review', { task_id: t.id, role_key: ROLE, client: 'claude-code', agent_id: 'innov-A', evidence: { ...EVIDENCE, acknowledge_drift: ['x'.repeat(30)] } });
  assert.equal(bad.status, 422, bad.text);
  const ok = await action('submit_for_review', { task_id: t.id, role_key: ROLE, client: 'claude-code', agent_id: 'innov-A', evidence: { ...EVIDENCE, acknowledge_drift: 'La ADR de caché se rechazó; se revisa en el sprint.' } });
  assert.equal(ok.status, 200, ok.text);
  // QA con drift_note demasiado corta: 409
  await new Promise((r) => setTimeout(r, 2100));
  const shortNote = await action('review_task', { task_id: t.id, decision: 'approve', checklist: ['DoD verificada'], reviewer_role: 'qa_security_guard', verification: { ...VERIFICATION, drift_note: 'ok' } });
  assert.equal(shortNote.status, 409, shortNote.text);
  assert.equal(shortNote.json.reason, 'spec_drift');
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
    assert.match(desc, /[úu]sal[oa]|use (it|this|when)/i, `la descripción de ${dir} dice cuándo usarla`);
  }

  // Una sola tarjeta A2A de descubrimiento, fuera de .well-known (no hay servidor A2A que anunciar)
  assert.ok(!paths.some((p) => p.startsWith('.well-known/')), 'no publica en .well-known');
  const cards = r.json.files.filter((f) => f.path === '.agents/agileforge-team.json');
  assert.equal(cards.length, 1);
  const card = JSON.parse(cards[0].content);
  const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8').replace(/^\uFEFF/, ''));
  assert.equal(card.version, pkg.version, 'la versión sale de package.json');
  for (const k of ['securitySchemes', 'security']) assert.equal(card[k], undefined, `sin ${k}: no hay endpoint que proteger`);
  assert.equal(card.capabilities.stateTransitionHistory, undefined);
  assert.doesNotMatch(cards[0].content, /\\\//, 'barras sin escapar');
  for (const k of ['name', 'description', 'version', 'capabilities', 'defaultInputModes', 'defaultOutputModes', 'skills']) {
    assert.ok(card[k] !== undefined, `falta ${k}`);
  }
  assert.equal(card.url, undefined, 'no anuncia un endpoint A2A que no existe');
  assert.equal(card.protocolVersion, undefined, 'sin url no declara una versión de protocolo A2A que exigiría url');
  assert.deepEqual(r.json.skipped, [], 'los ids snake_case del pack no chocan');
  const agentsMd = r.json.files.find((f) => f.path === 'AGENTS.md').content;
  assert.doesNotMatch(agentsMd, /\d{4}-\d{2}-\d{2}/, 'sin fecha: regenerar sin cambios no ensucia el diff');
  assert.match(agentsMd, /## Comandos del proyecto/);
  assert.match(agentsMd, /## Estilo y reglas/);
  assert.equal(card.preferredTransport, undefined);
  assert.equal(card.capabilities.streaming, false);
  assert.equal(card.skills.length, r.json.roles);
  for (const s of card.skills) assert.ok(s.id && s.name && s.description && Array.isArray(s.tags));
  assert.doesNotMatch(card.provider.url, /\/api\/?$|\/api\/api/, 'la URL del proveedor es la raíz de la app');

  const all = r.json.files.map((f) => f.content).join('\n');
  assert.ok(!all.includes(TOKEN), 'la exportación filtra el token');
  assert.equal((await api('GET', 'export/agents?project=no-existe-xyz')).status, 409, 'un agente solo exporta el proyecto activo');
  const webExport = await fetch(`${BASE}/api/export/agents?project=no-existe-xyz`, { headers: { Authorization: `Bearer ${TOKEN}`, 'X-AgileForge-Web-Proof': WEB_PROOF } });
  assert.equal(webExport.status, 404);
  await webExport.body?.cancel();
});

test('Exportación: comandos del repositorio, escape Markdown, URL pública y escritura confinada', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const { spawnSync } = await import('node:child_process');
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'af-export-'));
  try {
    fs.writeFileSync(path.join(ws, 'package.json'), JSON.stringify({ scripts: { test: 'node --test', 'build:x': 'tsc | tee', 'mal nombre': 'x' } }));
    fs.writeFileSync(path.join(ws, '.editorconfig'), 'root = true\n');
    const php = [
      'require_once "api/Repository.php";',
      'use AgileForge\\Repository;',
      '$out = ["full" => Repository::projectCommandsSection($argv[1]), "empty" => Repository::projectCommandsSection($argv[1] . "/no-existe"),',
      '  "cell" => Repository::mdCell("a|b *c* `d` <x>\\n[e](f)"), "slug" => Repository::skillName("QA__Lead!!")];',
      'echo json_encode($out, JSON_UNESCAPED_UNICODE);',
    ].join('\n');
    const r = spawnSync(process.env.AGILEFORGE_PHP || 'php', ['-r', php, ws], { cwd: ROOT, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr || r.stdout);
    const o = JSON.parse(r.stdout);
    assert.match(o.full, /\| `npm run test` \| node --test \|/);
    assert.match(o.full, /`npm run build:x` \| tsc \\\| tee/, 'el | del comando se escapa');
    assert.doesNotMatch(o.full, /mal nombre/, 'nombres de script raros no entran');
    assert.match(o.full, /`\.editorconfig`/);
    assert.match(o.empty, /No se detectaron scripts/);
    assert.equal(o.cell, 'a\\|b \\*c\\* \\`d\\` \\<x\\> \\[e\\](f)');
    assert.equal(o.slug, 'qa-lead');

    // URL pública: AGILEFORGE_PUBLIC_URL manda sobre el host de la petición (lo lee el servidor de pruebas)
    const card = JSON.parse((await api('GET', 'export/agents')).json.files.find((f) => f.path === '.agents/agileforge-team.json').content);
    if (process.env.AGILEFORGE_PUBLIC_URL) assert.equal(card.provider.url, process.env.AGILEFORGE_PUBLIC_URL.replace(/\/$/, '') + '/');
    else assert.match(card.provider.url, /^https?:\/\/[^/]+\/$|^https?:\/\/[^/]+\/.+\/$/);

    // Escritura confinada del script npm run export-agents
    const mod = await import(pathToFileURL(path.join(ROOT, 'bin', 'export-agents.mjs')).href);
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'af-export-out-'));
    try {
      const res = mod.writeFiles(out, [
        { path: 'AGENTS.md', content: '# ok' },
        { path: '.agents/skills/qa/SKILL.md', content: 'x' },
        { path: '../fuera.md', content: 'x' },
        { path: 'C:/Windows/x.md', content: 'x' },
        { path: '/etc/x', content: 'x' },
        { path: 'a//b.md', content: 'x' },
      ]);
      assert.deepEqual(res.written, ['AGENTS.md', '.agents/skills/qa/SKILL.md']);
      assert.equal(res.rejected.length, 4);
      assert.equal(fs.readFileSync(path.join(out, 'AGENTS.md'), 'utf8'), '# ok');
      assert.ok(!fs.existsSync(path.join(out, '..', 'fuera.md')));
      assert.deepEqual(mod.writeFiles(out, [{ path: 'nuevo.md', content: 'y' }], true).written, ['nuevo.md']);
      assert.ok(!fs.existsSync(path.join(out, 'nuevo.md')), '--dry-run no escribe');
      assert.throws(() => mod.parseArgs(['--out']), /--out necesita/);

      // AGENTS.md escrito a mano: no se pisa sin --force; el generado (con marca) sí se regenera
      fs.writeFileSync(path.join(out, 'AGENTS.md'), '# Mío, a mano');
      const gen = `# Equipo\n> ${mod.MARK}.\n`;
      const keep = mod.writeFiles(out, [{ path: 'AGENTS.md', content: gen }]);
      assert.deepEqual(keep.kept, ['AGENTS.md']);
      assert.equal(fs.readFileSync(path.join(out, 'AGENTS.md'), 'utf8'), '# Mío, a mano');
      assert.deepEqual(mod.writeFiles(out, [{ path: 'AGENTS.md', content: gen }], { force: true }).written, ['AGENTS.md']);
      assert.deepEqual(mod.writeFiles(out, [{ path: 'AGENTS.md', content: gen + 'v2' }]).written, ['AGENTS.md'], 'con marca se regenera');

      // Poda: el SKILL.md generado de un rol eliminado se borra; uno escrito a mano se respeta
      const sk = (n) => path.join(out, '.agents', 'skills', n);
      fs.mkdirSync(sk('viejo'), { recursive: true });
      fs.writeFileSync(path.join(sk('viejo'), 'SKILL.md'), `---\nname: viejo\n---\n<!-- ${mod.MARK} -->\n`);
      fs.mkdirSync(sk('manual'), { recursive: true });
      fs.writeFileSync(path.join(sk('manual'), 'SKILL.md'), '---\nname: manual\n---\nmía\n');
      const dry = mod.writeFiles(out, [{ path: '.agents/skills/qa/SKILL.md', content: `<!-- ${mod.MARK} -->` }], { dryRun: true });
      assert.deepEqual(dry.pruned, ['.agents/skills/viejo/SKILL.md']);
      assert.ok(fs.existsSync(sk('viejo')), '--dry-run no poda');
      const pr = mod.writeFiles(out, [{ path: '.agents/skills/qa/SKILL.md', content: `<!-- ${mod.MARK} -->` }]);
      assert.deepEqual(pr.pruned, ['.agents/skills/viejo/SKILL.md']);
      assert.ok(!fs.existsSync(sk('viejo')), 'carpeta del rol eliminado borrada');
      assert.ok(fs.existsSync(path.join(sk('manual'), 'SKILL.md')));
      assert.ok(fs.existsSync(path.join(sk('qa'), 'SKILL.md')));

      // Enlace simbólico (junction en Windows) que apunta fuera del destino: se rechaza
      const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'af-export-fuera-'));
      try {
        let linked = true;
        try {
          fs.symlinkSync(outside, sk('enlace'), 'junction');
        } catch (e) {
          if (e.code !== 'EPERM') throw e;
          linked = false; // el sistema no deja crear enlaces: no hay nada que comprobar
        }
        if (linked) {
          const viaLink = mod.writeFiles(out, [{ path: '.agents/skills/enlace/SKILL.md', content: 'x' }]);
          assert.deepEqual(viaLink.rejected, ['.agents/skills/enlace/SKILL.md']);
          assert.deepEqual(fs.readdirSync(outside), [], 'nada escrito fuera');
        }
      } finally {
        if (fs.existsSync(sk('enlace'))) fs.rmdirSync(sk('enlace')); // quita el enlace, no su destino
        fs.rmSync(outside, { recursive: true, force: true });
      }

      // main() de extremo a extremo con un panel simulado
      const files = [{ path: 'AGENTS.md', content: gen }, { path: '.agents/skills/qa/SKILL.md', content: `<!-- ${mod.MARK} -->` }];
      const run = async (argv, json, env = {}, cwd = out) => {
        const lines = [];
        const code = await mod.main(argv, { loadConnection: () => ({}), call: async () => ({ json }), env, cwd, log: (m) => lines.push(m), err: (m) => lines.push(m) });
        return { code, text: lines.join('\n') };
      };
      const projDir = fs.mkdtempSync(path.join(os.tmpdir(), 'af-export-proj-'));
      const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'af-export-flag-'));
      try {
        const byProject = await run([], { files, project_path: projDir }, { INIT_CWD: ROOT }, ROOT);
        assert.equal(byProject.code, 0, byProject.text);
        assert.ok(fs.existsSync(path.join(projDir, 'AGENTS.md')), 'sin --out escribe en la ruta del proyecto');
        const byFlag = await run(['--out', outDir], { files, project_path: projDir });
        assert.equal(byFlag.code, 0, byFlag.text);
        assert.ok(fs.existsSync(path.join(outDir, '.agents', 'skills', 'qa', 'SKILL.md')), '--out manda');
        // Sin ruta de proyecto y lanzado desde la instalación de AgileForge: se niega en vez de pisar su AGENTS.md
        const before = fs.readFileSync(path.join(ROOT, 'AGENTS.md'), 'utf8');
        const self = await run([], { files, project_path: null }, { INIT_CWD: ROOT }, ROOT);
        assert.equal(self.code, 2, self.text);
        assert.match(self.text, /instalación de AgileForge/);
        assert.equal(fs.readFileSync(path.join(ROOT, 'AGENTS.md'), 'utf8'), before);
        assert.ok(!fs.existsSync(path.join(ROOT, '.agents', 'skills', 'qa')));
        // Archivo ajeno en el destino: sale con 3 y lo dice
        fs.writeFileSync(path.join(outDir, 'AGENTS.md'), '# a mano');
        const clash = await run(['--out', outDir], { files });
        assert.equal(clash.code, 3);
        assert.match(clash.text, /--force/);
        assert.equal((await run(['--out', path.join(outDir, 'no-existe')], { files })).code, 2);
      } finally {
        fs.rmSync(projDir, { recursive: true, force: true });
        fs.rmSync(outDir, { recursive: true, force: true });
      }
    } finally {
      fs.rmSync(out, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }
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

test('Tiempo real: el stream marca su punto de partida, pide retry largo en el servidor embebido y avisa con reset si la base cambió', async () => {
  const get = async (headers = {}, qs = '') => {
    const r = await fetch(`${BASE}/api/stream${qs}`, { headers: { Authorization: `Bearer ${VIEW_TOKEN}`, ...headers } });
    assert.equal(r.status, 200);
    return r.text();
  };
  // Cliente nuevo sin eventos pendientes: recibe igualmente el id desde el que debe reanudar
  const fresh = await get();
  const m = fresh.match(/^retry: (\d+)\nid: (\d+)\n\n/);
  assert.ok(m, `el stream debe empezar con retry e id: ${fresh.slice(0, 80)}`);
  assert.equal(m[1], '5000', 'el servidor embebido (un solo hilo) pide reconectar sin prisa');
  assert.ok(!fresh.includes('event: reset'));
  // Last-Event-ID mayor que el último evento: la base es otra; reset con el id válido y sin eventos viejos
  const reset = await get({ 'Last-Event-ID': '999999999' });
  const r = reset.match(/^id: (\d+)\nevent: reset\ndata: (.+)$/m);
  assert.ok(r, 'debe llegar un evento reset');
  assert.equal(JSON.parse(r[2]).type, 'reset');
  assert.equal(r[1], m[2], 'el reset reanuda desde el último evento real');
});

test('Panel en vivo: el cliente guarda el id de partida, respeta retry y Retry-After, libera respuestas fallidas y propaga reset', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'realtime.js'), 'utf8')
    .replace(/^import .*$/m, 'const apiFetch = (u, o) => globalThis.__afFetch2(u, o);');
  const mod = await import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'));
  const p = mod.parseSseChunk('retry: 5000\nid: 12\n\n: ping\n\n');
  assert.deepEqual([p.events.length, p.lastId, p.retry], [0, '12', 5000], 'un bloque solo con id fija el punto de partida');

  const calls = [];
  let cancelled = false;
  globalThis.__afFetch2 = (url, opts) => {
    calls.push({ at: Date.now(), lastId: opts.headers['Last-Event-ID'] || null });
    if (calls.length === 1) {
      const body = new ReadableStream({ start() {}, cancel() { cancelled = true; } });
      return Promise.resolve(new Response(body, { status: 503, headers: { 'Content-Type': 'application/json', 'Retry-After': '1' } }));
    }
    const text = calls.length === 2
      ? 'retry: 1500\nid: 40\n\nid: 41\nevent: reset\ndata: {"type":"reset","id":41}\n\n'
      : 'retry: 1500\nid: 41\n\n';
    const body = new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(text)); c.close(); } });
    return Promise.resolve(new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } }));
  };
  const doc = { visibilityState: 'visible', addEventListener: () => {}, removeEventListener: () => {} };
  const events = [];
  const statuses = [];
  const stop = mod.connectBoardStream({ onEvent: (e) => events.push(e), onStatus: (v) => statuses.push(v), doc });
  const wait = (ms) => new Promise((res) => setTimeout(res, ms));
  await wait(3000);
  stop();
  delete globalThis.__afFetch2;
  assert.ok(cancelled, 'la respuesta 503 se cancela para liberar la conexión');
  assert.ok(calls.length >= 3, `debe reconectar tras el 503 y tras el cierre normal (${calls.length})`);
  assert.ok(calls[1].at - calls[0].at >= 900, 'respeta Retry-After: 1');
  assert.ok(calls[2].at - calls[1].at >= 1400, 'respeta el retry: 1500 del servidor tras el cierre normal');
  assert.equal(calls[2].lastId, '41', 'reanuda desde el id del reset');
  assert.deepEqual(events, [{ type: 'reset' }], 'el reset llega al panel para que recargue');
  assert.deepEqual(statuses, [true, false], 'el 503 no marca en vivo, el cierre normal no lo tumba y stop() sí');
});

test('Panel: la insignia de la cola de QA cuenta todo el tablero y separa lo que espera tu firma', async () => {
  const fs = await import('node:fs');
  const stubs = 'const appData = {}; const apiFetch = () => {}; const escapeHtml = (s) => String(s); const jsArg = (s) => JSON.stringify(s);'
    + ' const localTime = () => ""; const showToast = () => {}; const tr = (k, f) => f; const roleLabel = (r) => String(r);'
    + ' const avatarFor = () => ""; const statusLabel = (s) => s; const priorityLabel = (p) => p; const normalizePriority = (p) => p;'
    + ' const roleCan = () => true; const teamRoles = () => [];';
  const src = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'kanban.js'), 'utf8').replace(/^import .*$/gm, '');
  const mod = await import('data:text/javascript;base64,' + Buffer.from(stubs + '\n' + src).toString('base64'));
  const cls = new Set(['hidden']);
  const el = { textContent: '', title: '', attrs: {}, classList: { toggle: (c, on) => (on ? cls.add(c) : cls.delete(c)) }, setAttribute(k, v) { this.attrs[k] = v; } };
  const res = mod.renderQaQueueBadge([
    { status: 'revision' }, { status: 'revision', review_evidence: {} }, { status: 'revision', review_evidence: { qa_approved: { by: 'qa' } } },
    { status: 'backlog' }, { status: 'completada', review_evidence: { qa_approved: {} } },
  ], el);
  assert.deepEqual(res, { pending: 2, signoff: 1 });
  assert.ok(!cls.has('hidden'));
  assert.equal(el.textContent, 'QA 2 · ✍️ 1');
  assert.match(el.attrs['aria-label'], /2 por auditar QA · 1 esperan tu firma/);
  mod.renderQaQueueBadge([{ status: 'backlog' }], el);
  assert.ok(cls.has('hidden') && el.textContent === '', 'sin nada en revisión la insignia se oculta');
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
  }, { summary: { spans: 3, errors: 0, wall_ms: 120, tools: { claim_task: { calls: 2, errors: 1, total_ms: 40 }, viejo: 3 }, input_tokens: 10, output_tokens: 5, cost_usd: 0.01 } });
  assert.ok(!html.includes('<script>alert(1)'), 'el título se escapa');
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes('role="progressbar"'), 'el presupuesto es accesible');
  assert.ok(html.includes('cambió'), 'la deriva de la spec aparece');
  assert.ok(!html.includes('[object Object]'), 'la tabla de herramientas no pinta objetos');
  assert.ok(html.includes('<td>claim_task</td><td>2</td><td>1</td><td>40</td>'), 'llamadas, errores y ms por herramienta');
  assert.ok(html.includes('<td>viejo</td><td>3</td>'), 'formato antiguo (número) se trata como llamadas');
  assert.match(html, /Content-Security-Policy" content="default-src 'none'/, 'la vista declara CSP');
  const empty = ui.renderCardHtml({ id: 'T-2', title: 'x' }, null);
  assert.ok(empty.length > 100, 'sin datos se pintan estados vacíos');
  const meet = ui.renderMeetingHtml({ title: 'Daily', turns: [{ role_id: 'pm', name: 'PM', statement: '<b>hola</b>', timestamp: '10:00' }], action_items: ['A'] });
  assert.ok(meet.includes('&lt;b&gt;hola'));
});

test('Vistas MCP App: completada no marca la DoD, el tablero declara CSP y etiqueta, y _meta.ui sin dominios', async () => {
  const ui = await import('../mcp-server/dist/ui-app.js');
  const html = ui.renderCardHtml({ id: 'T-9', title: 't', status: 'completada', dod: '- [x] uno\n- [ ] dos' }, null);
  assert.ok(html.includes('Definition of Done (1/2)'), 'completada no infla la DoD');
  assert.ok(html.includes('completada'), 'badge de estado');
  assert.ok(html.includes('1 ítems de la DoD sin marcar'), 'avisa de los ítems sin marcar');
  const board = ui.renderBoardHtml({ project: { name: 'P' }, tasks: [] }, { leases: [] });
  assert.match(board, /Content-Security-Policy" content="default-src 'none'/, 'el tablero declara CSP');
  assert.match(board, /<label class="vh" for="q">/, 'el filtro tiene etiqueta');
  assert.deepEqual(ui.UI_META.ui.csp, { connectDomains: [], resourceDomains: [] });
  assert.equal(ui.UI_META.ui.prefersBorder, true);
  const spans = await import('../mcp-server/dist/tools/spans.js');
  for (const n of ['get_task', 'get_task_trace', 'record_spans']) assert.ok(spans.SKIP.has(n), `${n} no se traza`);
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
  let observed = null;
  const win = { parent, addEventListener: (t, fn) => { if (t === 'message') onMessage = fn; },
    ResizeObserver: function (cb) { this.observe = (el) => { observed = { el, cb }; }; } };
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
  assert.ok(observed && observed.el === doc.documentElement, 'observa el alto del documento');
  doc.documentElement.scrollHeight = 400;
  observed.cb();
  assert.ok(sent.some((m) => m.method === 'ui/notifications/size-changed' && m.params.height === 400), 'avisa cambios de alto fuera de show()');
  const sizes = sent.filter((m) => m.method === 'ui/notifications/size-changed').length;
  observed.cb();
  assert.equal(sent.filter((m) => m.method === 'ui/notifications/size-changed').length, sizes, 'sin cambio de alto no repite el aviso');
  onMessage({ source: parent, data: { jsonrpc: '2.0', method: 'ui/notifications/tool-result', params: { isError: true, content: [{ type: 'text', text: 'Error: 404' }] } } });
  assert.match(root.textContent, /No se pudo cargar la historia: Error: 404/);
  onMessage({ source: parent, data: { jsonrpc: '2.0', id: 99, method: 'ui/resource-teardown', params: {} } });
  assert.ok(sent.some((m) => m.id === 99 && m.result), 'responde al teardown');
});

test('Vista MCP App: aplica el tema del host, fija su origen y carga la traza con tools/call', async () => {
  const ui = await import('../mcp-server/dist/ui-app.js');
  const vm = await import('node:vm');
  const script = /<script>([\s\S]*)<\/script>/.exec(ui.renderCardViewHtml())[1];
  const mk = (tag) => ({
    tag, children: [], attrs: {}, style: {}, className: '', _text: '',
    set textContent(v) { this._text = v; this.children = []; },
    get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); },
    appendChild(c) { this.children.push(c); return c; },
    replaceChildren(...c) { this.children = c; },
    setAttribute(k, v) { this.attrs[k] = v; },
  });
  const root = mk('div');
  const vars = {};
  const htmlEl = { scrollHeight: 200, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, style: { setProperty: (k, v) => { vars[k] = v; } } };
  const sent = [];
  const targets = [];
  let onMessage = null;
  const parent = { postMessage: (m, o) => { sent.push(m); targets.push(o); } };
  const win = { parent, addEventListener: (t, fn) => { if (t === 'message') onMessage = fn; } };
  vm.runInNewContext(script, { window: win, document: { getElementById: () => root, createElement: mk, documentElement: htmlEl } });
  const ORIGIN = 'https://host.example';
  const init = sent.find((m) => m.method === 'ui/initialize');
  onMessage({ source: parent, origin: ORIGIN, data: { jsonrpc: '2.0', id: init.id, result: {
    protocolVersion: '2026-01-26', hostCapabilities: { serverTools: {} },
    hostContext: { theme: 'light', styles: { variables: { '--color-background-primary': '#fafafa', '--color-text-primary': 'red;}body{x' } } },
  } } });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(htmlEl.attrs['data-theme'], 'light', 'aplica hostContext.theme');
  assert.equal(vars['--bg'], '#fafafa', 'mapea las variables de estilo del host');
  assert.ok(!('--fg' in vars), 'descarta valores con inyección CSS');
  assert.equal(targets[targets.length - 1], ORIGIN, 'tras fijar el origen, postMessage ya no usa *');
  onMessage({ source: parent, origin: ORIGIN, data: { jsonrpc: '2.0', method: 'ui/notifications/host-context-changed', params: { theme: 'dark' } } });
  assert.equal(htmlEl.attrs['data-theme'], 'dark', 'reacciona a host-context-changed');
  onMessage({ source: parent, origin: 'https://evil.example', data: { jsonrpc: '2.0', method: 'ui/notifications/host-context-changed', params: { theme: 'light' } } });
  assert.equal(htmlEl.attrs['data-theme'], 'dark', 'ignora mensajes de otro origen');
  onMessage({ source: parent, origin: ORIGIN, data: { jsonrpc: '2.0', method: 'ui/notifications/tool-result', params: { structuredContent: { task: { id: 'US-1', title: 't' } } } } });
  assert.match(root.textContent, /Cargando la traza/);
  const call = sent.find((m) => m.method === 'tools/call');
  assert.deepEqual(JSON.parse(JSON.stringify(call.params)), { name: 'get_task_trace', arguments: { task_id: 'US-1', summary_only: true } });
  onMessage({ source: parent, origin: ORIGIN, data: { jsonrpc: '2.0', id: call.id, result: { structuredContent: { summary: { spans: 4, errors: 1, wall_ms: 90, tools: { claim_task: { calls: 3, errors: 1, total_ms: 50 } } } } } } });
  await new Promise((r) => setTimeout(r, 0));
  const text = root.textContent;
  assert.ok(text.includes('4 spans · 1 errores · 90 ms'), text);
  assert.ok(text.includes('claim_task3150'), 'tabla con llamadas, errores y ms');
});

test('Vista MCP App: sin serverTools remite a get_task_trace y un fallo de la traza se muestra', async () => {
  const ui = await import('../mcp-server/dist/ui-app.js');
  const vm = await import('node:vm');
  const script = /<script>([\s\S]*)<\/script>/.exec(ui.renderCardViewHtml())[1];
  const mk = () => ({ children: [], attrs: {}, style: {}, className: '', _text: '',
    set textContent(v) { this._text = v; this.children = []; },
    get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); },
    appendChild(c) { this.children.push(c); return c; }, replaceChildren(...c) { this.children = c; }, setAttribute(k, v) { this.attrs[k] = v; } });
  const run = (caps) => {
    const root = mk(); const sent = []; let on = null;
    const parent = { postMessage: (m) => sent.push(m) };
    vm.runInNewContext(script, { window: { parent, addEventListener: (t, fn) => { on = fn; } }, document: { getElementById: () => root, createElement: mk, documentElement: { scrollHeight: 1 } } });
    const init = sent.find((m) => m.method === 'ui/initialize');
    on({ source: parent, data: { jsonrpc: '2.0', id: init.id, result: { hostCapabilities: caps } } });
    return { root, sent, on: (d) => on({ source: parent, data: d }) };
  };
  const a = run({});
  await new Promise((r) => setTimeout(r, 0));
  a.on({ jsonrpc: '2.0', method: 'ui/notifications/tool-result', params: { structuredContent: { task: { id: 'US-2', title: 't' } } } });
  assert.match(a.root.textContent, /Pide get_task_trace en el chat/);
  assert.ok(!a.sent.some((m) => m.method === 'tools/call'));
  const b = run({ serverTools: {} });
  await new Promise((r) => setTimeout(r, 0));
  b.on({ jsonrpc: '2.0', method: 'ui/notifications/tool-result', params: { structuredContent: { task: { id: 'US-3', title: 't' } } } });
  const call = b.sent.find((m) => m.method === 'tools/call');
  b.on({ jsonrpc: '2.0', id: call.id, error: { code: -32000, message: 'sin permiso' } });
  await new Promise((r) => setTimeout(r, 0));
  assert.match(b.root.textContent, /No se pudo leer la traza: sin permiso/);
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

/** Arnés común de las vistas MCP App: DOM mínimo, host simulado y handshake ya hecho. */
async function bootView(html, hostCapabilities = {}) {
  const vm = await import('node:vm');
  const script = /<script>([\s\S]*)<\/script>/.exec(html)[1];
  const mk = (tag) => {
    const n = {
      tag, children: [], attrs: {}, style: {}, className: '', _text: '', disabled: false, listeners: {},
      set textContent(v) { this._text = v; this.children = []; },
      get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); },
      appendChild(c) { this.children.push(c); return c; },
      replaceChildren(...c) { this.children = c; },
      setAttribute(k, v) { this.attrs[k] = v; },
      addEventListener(t, fn) { this.listeners[t] = fn; },
    };
    return n;
  };
  const root = mk('div');
  const sent = [];
  let onMessage = null;
  const parent = { postMessage: (m) => sent.push(m) };
  const win = { parent, addEventListener: (t, fn) => { if (t === 'message') onMessage = fn; } };
  vm.runInNewContext(script, { window: win, document: { getElementById: () => root, createElement: mk, documentElement: { scrollHeight: 10 } } });
  const init = sent.find((m) => m.method === 'ui/initialize');
  const post = (data) => onMessage({ source: parent, origin: 'https://host.test', data: { jsonrpc: '2.0', ...data } });
  post({ id: init.id, result: { hostCapabilities } });
  await new Promise((r) => setTimeout(r, 0));
  const find = (n, pred) => pred(n) ? n : n.children.map((c) => find(c, pred)).find(Boolean);
  return { root, sent, post, init, find, tick: () => new Promise((r) => setTimeout(r, 0)) };
}

test('Vista MCP App: get_overview y get_meeting declaran su vista y los recursos están registrados', async () => {
  const { McpServer } = await import('../mcp-server/node_modules/@modelcontextprotocol/sdk/dist/esm/server/mcp.js');
  const { registerReadTools } = await import('../mcp-server/dist/tools/read.js');
  const ui = await import('../mcp-server/dist/ui-app.js');
  const server = new McpServer({ name: 't', version: '0' });
  const client = { cfg: { toolsets: null }, get: async () => ({}) };
  registerReadTools(server, client);
  ui.registerUiAppResource(server, client);
  assert.deepEqual(server._registeredTools.get_overview._meta, { ui: { resourceUri: ui.BOARD_VIEW_URI } });
  assert.deepEqual(server._registeredTools.get_meeting._meta, { ui: { resourceUri: ui.MEETING_VIEW_URI } });
  for (const uri of [ui.CARD_VIEW_URI, ui.BOARD_VIEW_URI, ui.MEETING_VIEW_URI]) {
    const r = server._registeredResources[uri];
    assert.ok(r, `recurso ${uri}`);
    const out = await r.readCallback(new URL(uri), {});
    assert.equal(out.contents[0].mimeType, 'text/html;profile=mcp-app');
    assert.ok(!/<\/script[\s\S]*<\/script/i.test(out.contents[0].text.replace(/<\/script>\s*<\/body>[\s\S]*$/i, '')), 'un solo cierre de script');
  }
});

test('Vista MCP App de get_meeting: pinta acta, acuerdos y transcripción como texto plano', async () => {
  const ui = await import('../mcp-server/dist/ui-app.js');
  const v = await bootView(ui.renderMeetingViewHtml());
  assert.ok(v.init.params.appInfo.name === 'agileforge-meeting');
  v.post({ method: 'ui/notifications/tool-result', params: { structuredContent: { meeting: {
    id: 'MEET-7', title: '<b>Refinamiento</b>', type: 'refinement', status: 'closed', summary: 'Se partió US-3', resolution: 'Aprobado',
    action_items: [{ title: 'Escribir ADR', assigned_to: 'architect' }, 'Medir latencia'],
    turns: [{ name: 'PM', statement: '<script>alert(1)</script>', timestamp: '2026-12-01 10:00' }],
  } } } });
  const t = v.root.textContent;
  assert.ok(t.includes('<b>Refinamiento</b>'), 'título sin interpretar');
  assert.ok(t.includes('Acuerdos (2)') && t.includes('Escribir ADR') && t.includes('architect') && t.includes('Medir latencia'));
  assert.ok(t.includes('<script>alert(1)</script>') && t.includes('1 intervenciones') && t.includes('Aprobado'));
  assert.ok(!v.find(v.root, (n) => n.tag === 'button'), 'sin serverTools no hay botón Actualizar');
  v.post({ method: 'ui/notifications/tool-result', params: { structuredContent: { foo: 1 } } });
  assert.match(v.root.textContent, /no trae ninguna reunión/);
});

test('Vista MCP App de get_overview: sprint, columnas, historias por estado y quién trabaja', async () => {
  const ui = await import('../mcp-server/dist/ui-app.js');
  const v = await bootView(ui.renderBoardViewHtml(), { serverTools: {} });
  v.post({ method: 'ui/notifications/tool-result', params: { structuredContent: {
    project: { id: 'P1', name: 'Demo' },
    sprint: { number: 3, name: 'S3', goal: 'Pagos', days_remaining: 4, points_done: 5, points_total: 10, progress_pct: 50 },
    columns: { backlog: { count: 1, points: 3 }, en_progreso: { count: 1, points: 2 }, revision: { count: 0, points: 0 }, completada: { count: 1, points: 5 } },
    tasks: [{ id: 'US-1', title: 'Login', status: 'en_progreso', role_name: 'Backend', locked_by: 'backend', locked_agent: 'claude-1' },
      { id: 'US-2', title: 'Pago', status: 'backlog' }, { id: 'US-3', title: 'Alta', status: 'completada' }],
    working: [{ role_id: 'backend', name: 'Backend', task_id: 'US-1', task_title: 'Login' }],
  } } });
  const t = v.root.textContent;
  assert.ok(t.includes('Tablero · Demo') && t.includes('Sprint 3') && t.includes('S3 — Pagos') && t.includes('4 días restantes'));
  assert.ok(t.includes('En progreso (1)') && t.includes('US-1 · Login — Backend') && t.includes('en uso: claude-1'));
  assert.ok(t.includes('Revisión (0)') && t.includes('Sin historias en esta columna.') && t.includes('Backend: US-1 · Login'));
  assert.equal(v.find(v.root, (n) => n.attrs.role === 'progressbar').attrs['aria-valuenow'], '50');
  assert.match(t, /Actualizado a las \d\d:\d\d:\d\d/);
  const btn = v.find(v.root, (n) => n.tag === 'button');
  btn.listeners.click();
  assert.equal(btn.disabled, true, 'se deshabilita mientras carga');
  const call = v.sent.filter((m) => m.method === 'tools/call').pop();
  assert.deepEqual(JSON.parse(JSON.stringify(call.params)), { name: 'get_overview', arguments: { project: 'P1' } });
  v.post({ id: call.id, result: { structuredContent: { project: { id: 'P1', name: 'Demo' }, sprint: null, columns: {}, tasks: [] } } });
  await v.tick();
  assert.match(v.root.textContent, /No hay sprint activo/);
});

test('Vista MCP App de get_task: «Actualizar» vuelve a pedir la historia y avisa si falla', async () => {
  const ui = await import('../mcp-server/dist/ui-app.js');
  const v = await bootView(ui.renderCardViewHtml(), { serverTools: {} });
  v.post({ method: 'ui/notifications/tool-result', params: { structuredContent: { task: { id: 'US-9', title: 'Uno', status: 'backlog' } } } });
  const traceCall = v.sent.filter((m) => m.method === 'tools/call').pop();
  v.post({ id: traceCall.id, result: { structuredContent: {} } });
  await v.tick();
  let btn = v.find(v.root, (n) => n.tag === 'button');
  assert.ok(btn && btn.textContent === 'Actualizar');
  btn.listeners.click();
  assert.equal(btn.textContent, 'Actualizando…');
  let call = v.sent.filter((m) => m.method === 'tools/call').pop();
  assert.deepEqual(JSON.parse(JSON.stringify(call.params)), { name: 'get_task', arguments: { task_id: 'US-9' } });
  v.post({ id: call.id, result: { isError: true, content: [{ type: 'text', text: 'Error: 500' }] } });
  await v.tick();
  assert.equal(btn.disabled, false, 'se reactiva tras el error');
  assert.match(v.root.textContent, /No se pudo actualizar: Error: 500/);
  btn.listeners.click();
  call = v.sent.filter((m) => m.method === 'tools/call').pop();
  v.post({ id: call.id, result: { structuredContent: { task: { id: 'US-9', title: 'Dos', status: 'revision' } } } });
  await v.tick();
  assert.ok(v.root.textContent.includes('US-9 · Dos'), 'pinta la versión nueva');
  btn = v.find(v.root, (n) => n.tag === 'button');
  assert.equal(btn.disabled, false);
});
