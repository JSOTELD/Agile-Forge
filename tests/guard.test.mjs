// Guard de reservas (bin/guard-leases.mjs + POST leases/check): identidad verificada, carpetas, revisión,
// purga de reservas muertas, lotes de más de 500 archivos e instalación del hook pre-commit.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { api, action, newTask, agentKey, BASE, TOKEN, ROOT } from './helpers.mjs';

const ROLE = 'backend_architect';
const A = { role_key: ROLE, client: 'claude-code', agent_id: 'guard-A' };
const B = { role_key: ROLE, client: 'gemini-cli', agent_id: 'guard-B' };
const GUARD = path.join(ROOT, 'bin', 'guard-leases.mjs');
const EVIDENCE = { files_changed: [path.join(ROOT, 'api', 'Repository.php')], tests_run: ['node tests/run.mjs'], summary: 'Entrega de prueba del guard' };
const VERIFICATION = { commands_run: ['npm test', 'node tests/run.mjs'], notes: 'Verificación exhaustiva de DoD y ejecución de pruebas unitarias sin fallos.' };

/** Ejecuta el guard como lo haría el hook, con la identidad del agente indicado. */
function guard(args, { agent = null, cwd = ROOT, env = {} } = {}) {
  const e = { ...process.env, AGILEFORGE_API_URL: `${BASE}/api`, AGILEFORGE_API_TOKEN: TOKEN, AGILEFORGE_TASK_ID: '', ...env };
  delete e.AGILEFORGE_AGENT_ID;
  delete e.AGILEFORGE_AGENT_KEY;
  if (agent) {
    e.AGILEFORGE_AGENT_ID = agent;
    e.AGILEFORGE_AGENT_KEY = agentKey(agent);
  }
  const r = spawnSync(process.execPath, [GUARD, ...args], { cwd, env: e, encoding: 'utf8' });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
}

function tmpRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'af-guard-'));
  const g = (...a) => spawnSync('git', a, { cwd: dir, encoding: 'utf8' });
  assert.equal(g('init', '-q').status, 0);
  return { dir, g };
}

async function claimedWithLease(files) {
  const t = await newTask();
  assert.equal((await api('POST', `tasks/${t.id}/claim`, A)).status, 200);
  const r = await api('POST', `tasks/${t.id}/leases`, { ...A, files });
  assert.equal(r.status, 200, r.text);
  return t;
}

test('Guard: task_id ajeno no salta la reserva y el agent_id del otro agente se oculta', async () => {
  const file = `src/guard-own-${Date.now()}.php`;
  const t = await claimedWithLease([file]);

  // B no puede hacer pasar como suya una historia tomada por A
  const spoof = await api('POST', 'leases/check', { ...B, files: [file], task_id: t.id });
  assert.equal(spoof.status, 200, spoof.text);
  assert.equal(spoof.json.ok, false);
  assert.equal(spoof.json.task_verified, false);
  assert.equal(spoof.json.conflicts[0].agent_id, 'otro-agente');

  // A sí: la historia está tomada por él
  const own = await api('POST', 'leases/check', { ...A, files: [file], task_id: t.id });
  assert.equal(own.json.ok, true, own.text);
  assert.equal(own.json.task_verified, true);

  // El panel web ve el agent_id real
  const web = await api('POST', 'leases/check', { client: 'web', files: [file] });
  assert.equal(web.json.conflicts[0].agent_id, 'guard-A');
});

test('Guard: una reserva de carpeta cubre todo lo que cuelga de ella', async () => {
  const dir = `src/mod-${Date.now()}/`;
  await claimedWithLease([dir]);
  const r = await api('POST', 'leases/check', { ...B, files: [`${dir}a/b/c.php`, 'src/otro.php'] });
  assert.equal(r.json.ok, false, r.text);
  assert.equal(r.json.conflicts.length, 1);
  assert.equal(r.json.conflicts[0].file, `${dir}a/b/c.php`);
});

test('Guard: la reserva sigue viva en revisión y se purga al completarse la historia', async () => {
  const file = `src/guard-rev-${Date.now()}.php`;
  const t = await claimedWithLease([file]);
  const sub = await action('submit_for_review', { task_id: t.id, role_key: ROLE, agent_id: 'guard-A', evidence: EVIDENCE });
  assert.equal(sub.status, 200, sub.text);

  const inReview = await api('POST', 'leases/check', { ...B, files: [file] });
  assert.equal(inReview.json.ok, false, `en revisión el código sigue protegido: ${inReview.text}`);

  await new Promise((r) => setTimeout(r, 2100));
  const ok = await action('review_task', { task_id: t.id, decision: 'approve', checklist: ['DoD verificada'], reviewer_role: 'qa_security_guard', verification: VERIFICATION });
  assert.equal(ok.status, 200, ok.text);
  // Con firma humana activa sigue en revisión (y protegida) hasta que el panel web la complete
  const stillReview = await api('POST', 'leases/check', { ...B, files: [file] });
  assert.equal(stillReview.json.ok, false, 'aprobada por QA y pendiente de firma: sigue protegida');
  const signed = await action('update_task_status', { task_id: t.id, status: 'completada', client: 'web' });
  assert.ok(signed.status < 300, signed.text);
  const after = await api('POST', 'leases/check', { ...B, files: [file] });
  assert.equal(after.json.ok, true, after.text);
});

test('Guard CLI: --help, opción desconocida, --files hasta la siguiente bandera y lotes de más de 500', async () => {
  const help = guard(['--help']);
  assert.equal(help.code, 0);
  assert.match(help.out, /--install/);
  const bad = guard(['--nope']);
  assert.equal(bad.code, 2);
  assert.match(bad.out, /Opción desconocida: --nope/);

  const file = `src/guard-cli-${Date.now()}.php`;
  const t = await claimedWithLease([file]);

  // --files se corta en --task (antes se tragaba la bandera como archivo)
  const blocked = guard(['--files', file, '--task', t.id], { agent: 'guard-B' });
  assert.equal(blocked.code, 1, blocked.out);
  assert.match(blocked.out, new RegExp(file.replace(/[.]/g, '\\.')));
  assert.match(blocked.out, /otro-agente/);
  assert.match(blocked.out, /no está tomada por tu agente/);

  // El archivo reservado va en la posición 600: antes se descartaba con slice(0, 500)
  const many = Array.from({ length: 599 }, (_, i) => `docs/libre-${i}.md`).concat(file);
  const batch = guard(['--files', ...many], { agent: 'guard-B' });
  assert.equal(batch.code, 1, batch.out);

  const mine = guard(['--files', file], { agent: 'guard-A' });
  assert.equal(mine.code, 0, mine.out);
});

test('Guard CLI: la historia sale de git config agileforge.task', async () => {
  const file = `src/guard-cfg-${Date.now()}.php`;
  const t = await claimedWithLease([file]);
  const { dir, g } = tmpRepo();
  try {
    assert.equal(g('config', 'agileforge.task', t.id).status, 0);
    const r = guard(['--files', file], { agent: 'guard-B', cwd: dir });
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, new RegExp(`${t.id} no está tomada por tu agente`));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Guard CLI: --install es idempotente, respeta un hook ajeno y --uninstall solo quita lo suyo', () => {
  const { dir, g } = tmpRepo();
  try {
    const hook = path.join(dir, '.git', 'hooks', 'pre-commit');
    assert.equal(guard(['--install'], { cwd: dir }).code, 0);
    assert.match(fs.readFileSync(hook, 'utf8'), /# agileforge-guard-leases/);
    assert.match(guard(['--install'], { cwd: dir }).out, /ya estaba instalado/);
    assert.equal(guard(['--uninstall'], { cwd: dir }).code, 0);
    assert.equal(fs.existsSync(hook), false, 'sin otro contenido el hook se borra');

    fs.writeFileSync(hook, '#!/bin/sh\necho propio\n');
    assert.match(guard(['--install'], { cwd: dir }).out, /añadido al final/);
    assert.equal(guard(['--uninstall'], { cwd: dir }).code, 0);
    assert.equal(fs.readFileSync(hook, 'utf8'), '#!/bin/sh\necho propio\n');
    assert.equal(g('status', '--short').status, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
