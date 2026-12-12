// Varios directores (Claude, Gemini…) del MISMO rol trabajando a la vez: el lock es por agente, no solo por rol.
import test from 'node:test';
import assert from 'node:assert/strict';
import { api, action, newTask } from './helpers.mjs';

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

  // El tablero dice qué agente concreto la tiene
  const g = await api('GET', `tasks/${t.id}`);
  assert.equal(g.status, 200);
  assert.equal((g.json.task ?? g.json).locked_agent, 'claude-code-A');

  // El panel web (humano) sigue pudiendo mover la historia
  const web = await action('update_task_status', { task_id: t.id, status: 'backlog', client: 'web' });
  assert.equal(web.status, 200, web.text);
});

test('Directores: sin agent_id se mantiene el comportamiento por rol (compatibilidad)', async () => {
  const t = await newTask();
  const legacy = { role_key: ROLE, client: 'mcp' };
  assert.equal((await api('POST', `tasks/${t.id}/claim`, legacy)).status, 200);
  assert.equal((await api('POST', `tasks/${t.id}/heartbeat`, legacy)).status, 200);
  assert.equal((await api('POST', `tasks/${t.id}/claim`, { role_key: 'frontend_master', client: 'mcp' })).status, 409);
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
