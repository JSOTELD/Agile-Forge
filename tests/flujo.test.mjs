// Flujo de directores: puertas que un agente no debe poder saltarse (auditoría del tribunal, ronda 1).
import test from 'node:test';
import assert from 'node:assert/strict';
import { api, action, newTask } from './helpers.mjs';

const PLAN = { summary: 'Plan de contrato para la puerta de aprobación', steps: ['a'], files_to_touch: ['x.php'], risks: [] };

test('Plan: el autor no se aprueba a sí mismo, un rol sin capacidad no revisa y un plan ya revisado no se re-dictamina', async () => {
  const t = await newTask({ assigned_to: 'lead_architect' });
  const author = { role_key: 'lead_architect', client: 'claude-code', agent_id: 'plan-lead' };
  assert.equal((await api('POST', `tasks/${t.id}/claim`, author)).status, 200);
  const sub = await api('POST', `tasks/${t.id}/plan`, { ...PLAN, ...author });
  assert.equal(sub.status, 200, sub.text);

  const self = await api('POST', `tasks/${t.id}/plan/approve`, { decision: 'approve', reviewer_role: 'lead_architect', client: 'claude-code', agent_id: 'plan-lead' });
  assert.equal(self.status, 403, self.text);

  const noCap = await api('POST', `tasks/${t.id}/plan/approve`, { decision: 'approve', reviewer_role: 'backend_architect', client: 'claude-code', agent_id: 'plan-be' });
  assert.equal(noCap.status, 403, noCap.text);

  const ok = await api('POST', `tasks/${t.id}/plan/approve`, { decision: 'approve', reviewer_role: 'qa_security_guard', client: 'claude-code', agent_id: 'plan-qa' });
  assert.equal(ok.status, 200, ok.text);
  assert.equal(ok.json.plan.status, 'approved');

  const again = await api('POST', `tasks/${t.id}/plan/approve`, { decision: 'request_changes', reviewer_role: 'qa_security_guard', client: 'claude-code', agent_id: 'plan-qa' });
  assert.equal(again.status, 409, again.text);
});

test('create_task desde un agente siempre entra en backlog (no puede saltar a revisión)', async () => {
  const r = await action('create_task', {
    title: 'Historia que intenta nacer en revisión', assigned_to: 'backend_architect', story_points: 2, priority: 'media',
    user_story: 'Como agente quiero saltarme el flujo', dod: 'No debe poder', status: 'revision', client: 'claude-code',
  });
  assert.equal(r.status, 201, r.text);
  assert.equal(r.json.task.status, 'backlog');
});

test('Una historia completada no la reabre ni la edita un agente; el panel web sí', async () => {
  const t = await newTask();
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(process.env.AGILEFORGE_DB_PATH);
  db.prepare("UPDATE tasks SET status = 'completada' WHERE id = ?").run(t.id);
  db.close();

  const st = await action('update_task_status', { task_id: t.id, status: 'en_progreso', role: 'backend_architect', client: 'claude-code' });
  assert.equal(st.status, 409, st.text);
  const ed = await action('update_task', { task_id: t.id, title: 'Título cambiado por un agente', role: 'backend_architect', client: 'claude-code' });
  assert.ok(ed.status >= 400, ed.text);

  const web = await action('update_task_status', { task_id: t.id, status: 'backlog', client: 'web' });
  assert.equal(web.status, 200, web.text);
});

test('Lote de historias: todo o nada (un fallo no deja historias huérfanas)', async () => {
  const title = `Lote atómico ${Date.now()}`;
  const r = await api('POST', 'tasks/batch', {
    client: 'claude-code',
    tasks: [
      { title, assigned_to: 'backend_architect', story_points: 2, priority: 'media', user_story: 'Como equipo quiero un lote', dod: 'ok' },
      { title: `${title} B`, assigned_to: 'backend_architect', story_points: 2, priority: 'media', user_story: 'Como equipo quiero un lote', dod: 'ok', depends_on: ['#7'] },
    ],
  });
  assert.equal(r.status, 422, r.text);
  const s = await api('GET', `search?q=${encodeURIComponent(title)}&scope=tasks`);
  assert.equal(s.status, 200, s.text);
  assert.equal((s.json.tasks ?? []).length, 0, 'quedó creada la primera historia del lote fallido');
});

test('Reunión: convertir acuerdos dos veces a la vez crea las historias una sola vez', async () => {
  const st = await action('start_meeting', { topic: 'Reunión de conversión concurrente', participants: ['project_manager', 'lead_architect'] });
  assert.equal(st.status, 200, st.text);
  const id = st.json.meeting?.id || st.json.id;
  const cl = await action('close_meeting', {
    meeting_id: id,
    summary: 'Resumen de prueba con más de quince caracteres',
    resolution: 'Resolución de prueba con más de diez caracteres',
    action_items: [{ title: 'Acuerdo único', assigned_to: 'project_manager', story_points: 1 }],
  });
  assert.equal(cl.status, 200, cl.text);

  const [a, b] = await Promise.all([
    action('convert_meeting_to_tasks', { meeting_id: id }),
    action('convert_meeting_to_tasks', { meeting_id: id }),
  ]);
  const codes = [a.status, b.status].sort();
  assert.deepEqual(codes, [200, 409], `${a.text} | ${b.text}`);
});

// Tribunal, ronda 1: huecos del lock por agente
const A = { role_key: 'backend_architect', client: 'claude-code', agent_id: 'tribunal-A' };
const B = { role_key: 'backend_architect', client: 'gemini-cli', agent_id: 'tribunal-B' };

test('Sin claim no se empieza: ni update_task_status(en_progreso) ni heartbeat crean el lock', async () => {
  const t = await newTask();
  const st = await action('update_task_status', { task_id: t.id, status: 'en_progreso', role: 'backend_architect', client: 'claude-code', agent_id: 'tribunal-A' });
  assert.equal(st.status, 409, st.text);
  const hb = await api('POST', `tasks/${t.id}/heartbeat`, A);
  assert.equal(hb.status, 409, hb.text);
  const got = await api('GET', `tasks/${t.id}`);
  assert.equal(got.json.task?.status ?? got.json.status, 'backlog');
});

test('Otro agente del mismo rol no entrega ni libera reservas de una historia ajena', async () => {
  const t = await newTask();
  assert.equal((await api('POST', `tasks/${t.id}/claim`, A)).status, 200);
  const rel = await api('POST', `tasks/${t.id}/leases/release`, { client: 'gemini-cli', agent_id: 'tribunal-B' });
  assert.equal(rel.status, 409, rel.text);
  const sub = await action('submit_for_review', { task_id: t.id, ...B, evidence: { files_changed: ['api/Repository.php'], tests_run: ['node tests/run.mjs'], summary: 'Entrega ajena de prueba' } });
  assert.equal(sub.status, 409, sub.text);
  const hb = await api('POST', `tasks/${t.id}/heartbeat`, A);
  assert.equal(hb.status, 200, hb.text);
  assert.equal(hb.json.locked_agent, 'tribunal-A');
});

test('Una historia con el lock caducado vuelve a la cola de claim_next_task y cambia de agente', async () => {
  const t = await newTask();
  assert.equal((await api('POST', `tasks/${t.id}/claim`, A)).status, 200);
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(process.env.AGILEFORGE_DB_PATH);
  db.prepare("UPDATE tasks SET priority = 'critica', created_at = '2000-01-01 00:00:00', locked_at = datetime('now', '-2 hours') WHERE id = ?").run(t.id);
  db.close();
  const next = await api('POST', 'tasks/next/claim', B);
  assert.equal(next.status, 200, next.text);
  const id = next.json.task?.id ?? next.json.id;
  assert.equal(id, t.id, next.text);
  assert.equal(next.json.locked_agent, 'tribunal-B');
});

test('update_task tampoco empieza una historia sin claim y el 409 no revela el agente dueño', async () => {
  const t = await newTask();
  const up = await action('update_task', { task_id: t.id, status: 'en_progreso', role: 'backend_architect', client: 'claude-code', agent_id: 'tribunal-A' });
  assert.notEqual(up.status, 200, up.text);
  const got = await api('GET', `tasks/${t.id}`);
  assert.equal(got.json.task?.status ?? got.json.status, 'backlog');

  assert.equal((await api('POST', `tasks/${t.id}/claim`, A)).status, 200);
  const steal = await api('POST', `tasks/${t.id}/claim`, B);
  assert.equal(steal.status, 409, steal.text);
  assert.ok(!steal.text.includes('tribunal-A'), steal.text);
  assert.ok(steal.text.includes('claim_next_task'), steal.text);
});

test('Plan: el mismo agente no se aprueba cambiando de rol', async () => {
  const t = await newTask({ assigned_to: 'lead_architect' });
  assert.equal((await api('POST', `tasks/${t.id}/claim`, { role_key: 'lead_architect', client: 'claude-code', agent_id: 'tribunal-P' })).status, 200);
  const sub = await api('POST', `tasks/${t.id}/plan`, { ...PLAN, role_key: 'lead_architect', client: 'claude-code', agent_id: 'tribunal-P' });
  assert.equal(sub.status, 200, sub.text);
  const same = await api('POST', `tasks/${t.id}/plan/approve`, { decision: 'approve', reviewer_role: 'qa_security_guard', client: 'claude-code', agent_id: 'tribunal-P' });
  assert.equal(same.status, 403, same.text);
  const other = await api('POST', `tasks/${t.id}/plan/approve`, { decision: 'approve', reviewer_role: 'qa_security_guard', client: 'claude-code', agent_id: 'tribunal-Q' });
  assert.equal(other.status, 200, other.text);
});

// Tribunal, ronda 3: un lock vencido no revierte una entrega ni se adopta renovando
test('Con el lock vencido, una historia en revisión no se toma ni se revierte, y el heartbeat ajeno no la adopta', async () => {
  const t = await newTask();
  assert.equal((await api('POST', `tasks/${t.id}/claim`, A)).status, 200);
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(process.env.AGILEFORGE_DB_PATH);
  db.prepare("UPDATE tasks SET locked_at = datetime('now', '-2 hours') WHERE id = ?").run(t.id);
  const hb = await api('POST', `tasks/${t.id}/heartbeat`, B);
  assert.equal(hb.status, 409, hb.text);
  db.prepare("UPDATE tasks SET status = 'revision' WHERE id = ?").run(t.id);
  db.close();
  const otro = { role_key: 'frontend_master', client: 'gemini-cli', agent_id: 'tribunal-C' };
  const claim = await api('POST', `tasks/${t.id}/claim`, otro);
  assert.equal(claim.status, 409, claim.text);
  const back = await action('update_task_status', { task_id: t.id, status: 'backlog', role: 'frontend_master', client: 'gemini-cli', agent_id: 'tribunal-C' });
  assert.equal(back.status, 409, back.text);
  const got = await api('GET', `tasks/${t.id}`);
  assert.equal(got.json.task?.status ?? got.json.status, 'revision');
});
