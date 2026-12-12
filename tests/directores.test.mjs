// Varios directores (Claude, Gemini…) del MISMO rol trabajando a la vez: el lock es por agente, no solo por rol.
import test from 'node:test';
import assert from 'node:assert/strict';
import { api, action, newTask, agentKey } from './helpers.mjs';

const ROLE = 'backend_architect';
const claude = { role_key: ROLE, client: 'claude-code', agent_id: 'claude-code-A' };
const gemini = { role_key: ROLE, client: 'gemini-cli', agent_id: 'gemini-cli-B' };

test('Directores: el lock de una historia es del agente que la tomó, no de todo su rol', async () => {
  const t = await newTask();
  const c1 = await api('POST', `tasks/${t.id}/claim`, claude);
  assert.equal(c1.status, 200, c1.text);
  assert.equal(c1.json.locked_agent, 'claude-code-A');

  // Otro agente del mismo rol no puede tomarla, renovarla, cederla, moverla ni liberar sus reservas
  assert.equal((await api('POST', `tasks/${t.id}/claim`, gemini)).status, 409);
  assert.equal((await api('POST', `tasks/${t.id}/heartbeat`, gemini)).status, 409);
  const ho = await api('POST', `tasks/${t.id}/handoff`, { ...gemini, from_role: ROLE, to_role: 'frontend_master', completed: ['a'], remaining: ['b'] });
  assert.equal(ho.status, 409, ho.text);
  const st = await action('update_task_status', { task_id: t.id, status: 'backlog', role: ROLE, client: 'gemini-cli', agent_id: 'gemini-cli-B' });
  assert.equal(st.status, 409, st.text);
  assert.equal((await api('POST', `tasks/${t.id}/leases`, { ...gemini, files: ['src/x.php'] })).status, 409);

  // El dueño sí puede, y reservar deja constancia del agente
  assert.equal((await api('POST', `tasks/${t.id}/heartbeat`, claude)).status, 200);
  const lease = await api('POST', `tasks/${t.id}/leases`, { ...claude, files: ['src/x.php'] });
  assert.equal(lease.status, 200, lease.text);
  assert.equal((await api('POST', `tasks/${t.id}/leases/release`, gemini)).status, 409);
  assert.equal((await api('POST', `tasks/${t.id}/leases/release`, claude)).status, 200);

  // El dueño ve su agent_id; otro agente solo ve que la tiene "otro-agente" (no aprende identidades ajenas)
  const own = await api('GET', `tasks/${t.id}`, undefined, undefined, { as: 'claude-code-A' });
  assert.equal(own.status, 200, own.text);
  assert.equal(own.json.task.locked_agent, 'claude-code-A');
  const other = await api('GET', `tasks/${t.id}`, undefined, undefined, { as: 'gemini-cli-B' });
  assert.equal(other.json.task.locked_agent, 'otro-agente');
  const anon = await api('GET', `tasks/${t.id}`);
  assert.equal(anon.json.task.locked_agent, 'otro-agente');

  // El panel web (humano) sigue pudiendo mover la historia
  const web = await action('update_task_status', { task_id: t.id, status: 'backlog', client: 'web' });
  assert.equal(web.status, 200, web.text);
});

test('Directores: tomar una historia exige identidad de agente con su clave', async () => {
  const t = await newTask();
  const anon = { role_key: ROLE, client: 'mcp' };
  // Sin agent_id no se toma nada: un lock sin dueño lo podría heredar cualquiera del rol
  const r1 = await api('POST', `tasks/${t.id}/claim`, anon, undefined, { noAgent: true });
  assert.equal(r1.status, 422, r1.text);
  assert.equal((await api('POST', 'tasks/next/claim', anon, undefined, { noAgent: true })).status, 422);

  // agent_id sin clave: 401. Clave equivocada para un agent_id ya registrado: 403 (suplantación)
  const id = 'claude-code-clave';
  const ok = await api('POST', `tasks/${t.id}/claim`, { ...anon, agent_id: id });
  assert.equal(ok.status, 200, ok.text);
  const sinClave = await fetchNoKey(`tasks/${t.id}/heartbeat`, { ...anon, agent_id: id });
  assert.equal(sinClave, 401);
  const falsa = await api('POST', `tasks/${t.id}/heartbeat`, { ...anon, agent_id: id }, undefined, { agentKey: agentKey('otro') });
  assert.equal(falsa.status, 403, falsa.text);
  assert.equal((await api('POST', `tasks/${t.id}/heartbeat`, { ...anon, agent_id: id })).status, 200);
  // Otro rol no la toma
  assert.equal((await api('POST', `tasks/${t.id}/claim`, { role_key: 'frontend_master', client: 'mcp', agent_id: 'fe-1' })).status, 409);
});

async function fetchNoKey(route, body) {
  const r = await api('POST', route, body, undefined, { agentKey: '' });
  return r.status;
}

test('Directores: plan, entrega y reservas exigen el lock vigente del propio agente', async () => {
  const t = await newTask();
  const a = { role_key: ROLE, client: 'claude-code', agent_id: 'plan-autor' };
  const b = { role_key: ROLE, client: 'gemini-cli', agent_id: 'plan-revisor' };
  // Sin lock no se reserva ni se propone plan
  assert.equal((await api('POST', `tasks/${t.id}/leases`, { ...a, files: ['src/y.php'] })).status, 409);
  assert.equal((await api('POST', `tasks/${t.id}/claim`, a)).status, 200);
  const plan = await api('POST', `tasks/${t.id}/plan`, { ...a, summary: 'Plan de prueba del lock vigente', steps: ['uno'], files_to_touch: ['src/y.php'], risks: [] });
  assert.equal(plan.status, 200, plan.text);
  // Otro agente del rol no propone plan sobre el lock ajeno
  assert.equal((await api('POST', `tasks/${t.id}/plan`, { ...b, summary: 'Plan ajeno sobre lock de otro', steps: ['x'] })).status, 409);
  // Entregar con el plan sin aprobar: 409
  const evidence = { files_changed: ['src/y.php'], tests_run: ['node tests/run.mjs'], summary: 'Entrega antes de aprobar el plan' };
  const early = await action('submit_for_review', { task_id: t.id, role: ROLE, client: 'claude-code', agent_id: 'plan-autor', evidence });
  assert.equal(early.status, 409, early.text);
  // Revisor con capacidad y otra identidad aprueba; entonces la entrega pasa
  const ap = await api('POST', `tasks/${t.id}/plan/approve`, { decision: 'approve', reviewer_role: 'qa_security_guard', client: 'gemini-cli', agent_id: 'plan-revisor' });
  assert.equal(ap.status, 200, ap.text);
  const ok = await action('submit_for_review', { task_id: t.id, role: ROLE, client: 'claude-code', agent_id: 'plan-autor', evidence });
  assert.equal(ok.status, 200, ok.text);
});

test('Directores: tasks/next/claim reparte historias distintas a agentes concurrentes', async () => {
  const ids = [];
  for (let i = 0; i < 4; i++) ids.push((await newTask({ priority: 'critica' })).id);
  const agents = ['a1', 'a2', 'a3', 'a4'].map((id) => ({ role_key: ROLE, client: 'gemini-cli', agent_id: `gemini-${id}` }));
  const res = await Promise.all(agents.map((a) => api('POST', 'tasks/next/claim', a)));
  const got = res.map((r) => { assert.equal(r.status, 200, r.text); return r.json.task?.id; }).filter(Boolean);
  assert.equal(new Set(got).size, got.length, `historias repetidas: ${got.join(',')}`);
  for (const r of res) if (r.json.task) assert.equal(r.json.locked_by, ROLE);

  const bad = await api('POST', 'tasks/next/claim', { role_key: 'no_existe', client: 'mcp' });
  assert.equal(bad.status, 422);
});

test('Directores: una dependencia debe existir y ser del mismo proyecto', async () => {
  const base = await newTask();
  const ok = await newTask({ depends_on: [base.id] });
  assert.ok(ok.id);
  const missing = await action('create_task', { title: 'Depende de una historia inexistente', assigned_to: ROLE, story_points: 1, priority: 'baja', depends_on: ['US-99999'], client: 'web' });
  assert.ok(missing.status >= 400 && missing.status < 500, missing.text);
  assert.match(missing.text, /no existe/);
});
