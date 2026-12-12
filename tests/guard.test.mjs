// Guard de reservas (bin/guard-leases.mjs + POST leases/check): identidad verificada, carpetas, revisión,
// purga de reservas muertas, lotes de más de 500 archivos e instalación del hook pre-commit.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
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

    // Hook ajeno que termina con exit 0: el guard va tras el shebang para que llegue a ejecutarse
    fs.writeFileSync(hook, '#!/bin/sh\necho propio\n');
    const inst = guard(['--install'], { cwd: dir });
    assert.match(inst.out, /añadido al principio/);
    assert.match(inst.out, /AGILEFORGE_GUARD_STRICT=1/);
    const body = fs.readFileSync(hook, 'utf8').split('\n');
    assert.equal(body[0], '#!/bin/sh');
    assert.equal(body[1], '# agileforge-guard-leases');
    assert.equal(body[3], 'echo propio');
    assert.equal(guard(['--uninstall'], { cwd: dir }).code, 0);
    assert.equal(fs.readFileSync(hook, 'utf8'), '#!/bin/sh\necho propio\n');
    assert.equal(g('status', '--short').status, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Guard CLI: un renombrado cuenta por la ruta original y el proyecto sale de git config agileforge.project', async () => {
  const stamp = Date.now();
  const file = `src/guard-mv-${stamp}.php`;
  await claimedWithLease([file]);
  const { dir, g } = tmpRepo();
  try {
    g('config', 'user.email', 't@t');
    g('config', 'user.name', 't');
    fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
    fs.writeFileSync(path.join(dir, file), '<?php echo 1;\n');
    assert.equal(g('add', '.').status, 0);
    assert.equal(g('commit', '-qm', 'base', '--no-verify').status, 0);
    // git mv al otro nombre: --name-only solo daba la ruta nueva y el borrado del original pasaba sin mirar
    assert.equal(g('mv', file, `src/guard-mv-nuevo ${stamp}.php`).status, 0);
    const r = guard([], { agent: 'guard-B', cwd: dir });
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, new RegExp(file.replace(/[.]/g, '\\.')));

    // Proyecto del worktree distinto del activo: el servidor lo rechaza y el guard (no estricto) avisa y deja pasar
    assert.equal(g('config', 'agileforge.project', 'otro-proyecto-xyz').status, 0);
    const other = guard([], { agent: 'guard-B', cwd: dir });
    assert.equal(other.code, 0, other.out);
    assert.match(other.out, /no se pudo comprobar/);
    const strict = guard([], { agent: 'guard-B', cwd: dir, env: { AGILEFORGE_GUARD_STRICT: '1' } });
    assert.equal(strict.code, 1, strict.out);

    // Sin identidad avisa de que las reservas propias contarán como ajenas
    g('config', '--unset', 'agileforge.project');
    assert.match(guard([], { cwd: dir }).out, /falta la identidad del agente/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Reservas: carpeta frente a archivo, mayúsculas y rutas fuera del repositorio', async () => {
  const dir = `src/guard-dir-${Date.now()}/`;
  await claimedWithLease([dir]);
  // Otro agente no puede reservar un archivo dentro de la carpeta reservada, ni la misma ruta con otras mayúsculas
  const t2 = await newTask();
  assert.equal((await api('POST', `tasks/${t2.id}/claim`, B)).status, 200);
  const inner = await api('POST', `tasks/${t2.id}/leases`, { ...B, files: [`${dir}x.php`] });
  assert.equal(inner.status, 409, inner.text);
  const upper = await api('POST', `tasks/${t2.id}/leases`, { ...B, files: [dir.toUpperCase()] });
  assert.equal(upper.status, 409, upper.text);
  // El guard tampoco distingue mayúsculas
  const chk = await api('POST', 'leases/check', { ...B, files: [`${dir.toUpperCase()}Y.PHP`] });
  assert.equal(chk.status, 200, chk.text);
  assert.equal(chk.json.ok, false);
  // Rutas que salen del repositorio o absolutas: 422 en los dos sitios
  for (const bad of ['../fuera.php', 'src/../../x.php', 'C:/Windows/x.php', '\\\\srv\\share\\x.php']) {
    assert.equal((await api('POST', `tasks/${t2.id}/leases`, { ...B, files: [bad] })).status, 422, bad);
    assert.equal((await api('POST', 'leases/check', { ...B, files: [bad] })).status, 422, bad);
  }
});

test('Guard: un lock en curso sin heartbeat en más de 30 minutos libera sus reservas', async () => {
  const file = `src/guard-stale-${Date.now()}.php`;
  const t = await claimedWithLease([file]);
  const blocked = await api('POST', 'leases/check', { ...B, files: [file] });
  assert.equal(blocked.json.ok, false, blocked.text);

  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(process.env.AGILEFORGE_DB_PATH);
  const old = new Date(Date.now() - 40 * 60 * 1000).toISOString().slice(0, 19).replace('T', ' ');
  db.prepare('UPDATE tasks SET locked_at = ? WHERE id = ?').run(old, t.id);
  db.close();

  const after = await api('POST', 'leases/check', { ...B, files: [file] });
  assert.equal(after.status, 200, after.text);
  assert.equal(after.json.ok, true, after.text);
  assert.ok(after.json.released_stale >= 1, after.text);
  const act = await api('GET', `tasks/${t.id}`);
  assert.match(JSON.stringify(act.json), /leases_force_released/);
});

test('Guard: sin project, el proyecto sale de la historia (task_id) y no del proyecto activo', async () => {
  const file = `src/guard-proj-${Date.now()}.php`;
  const t = await claimedWithLease([file]);
  const other = `guard-otro-${Date.now()}`;
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(process.env.AGILEFORGE_DB_PATH);
  const orig = db.prepare('SELECT project_id FROM tasks WHERE id = ?').get(t.id).project_id;
  db.prepare('INSERT INTO projects (id, name, path, active) VALUES (?, ?, ?, 0)').run(other, 'Otro', '/tmp/otro');
  db.prepare('UPDATE tasks SET project_id = ? WHERE id = ?').run(other, t.id);
  db.prepare('UPDATE file_leases SET project_id = ? WHERE task_id = ?').run(other, t.id);
  try {
    // Con la historia, B ve la reserva del otro proyecto aunque no lo tenga activo
    const viaTask = await api('POST', 'leases/check', { ...B, files: [file], task_id: t.id });
    assert.equal(viaTask.status, 200, viaTask.text);
    assert.equal(viaTask.json.project_id, other);
    assert.equal(viaTask.json.ok, false);
    // Sin historia ni project, manda el proyecto activo, donde no hay reserva
    const active = await api('POST', 'leases/check', { ...B, files: [file] });
    assert.equal(active.json.ok, true, active.text);
    assert.notEqual(active.json.project_id, other);
  } finally {
    db.prepare('UPDATE file_leases SET project_id = ? WHERE task_id = ?').run(orig, t.id);
    db.prepare('UPDATE tasks SET project_id = ? WHERE id = ?').run(orig, t.id);
    db.prepare('DELETE FROM projects WHERE id = ?').run(other);
    db.close();
  }
});

test('Guard: panel caído deja pasar por defecto y detiene con AGILEFORGE_GUARD_STRICT=1; falta de clave se nombra', async () => {
  const { check, hookCommand } = await import(pathToFileURL(GUARD).href);
  const logs = [];
  const orig = console.error;
  console.error = (...a) => logs.push(a.join(' '));
  try {
    const down = async () => ({ status: 0, json: null, error: 'sin conexión con http://127.0.0.1:9' });
    const base = { loadConnection: () => ({ apiUrl: 'x', token: 't', agentId: 'guard-A', agentKey: 'k'.repeat(32) }), call: down, ownTask: () => null, ownProject: () => null };
    assert.equal(await check({ files: ['a.php'] }, { ...base, env: {} }), 0);
    assert.match(logs.join('\n'), /Se continúa/);
    assert.equal(await check({ files: ['a.php'] }, { ...base, env: { AGILEFORGE_GUARD_STRICT: '1' } }), 1);
    assert.match(logs.join('\n'), /Commit detenido \(AGILEFORGE_GUARD_STRICT=1\)/);

    // Sin conexión configurada: misma regla
    const noConn = { ...base, loadConnection: () => { throw new Error('Falta la conexión con el panel.'); } };
    assert.equal(await check({ files: ['a.php'] }, { ...noConn, env: {} }), 0);
    assert.equal(await check({ files: ['a.php'] }, { ...noConn, env: { AGILEFORGE_GUARD_STRICT: '1' } }), 1);

    // agent_id sin clave: el aviso nombra AGILEFORGE_AGENT_KEY
    logs.length = 0;
    const ok = async () => ({ status: 200, json: { ok: true, conflicts: [], released_stale: 0 } });
    const noKey = { ...base, call: ok, loadConnection: () => ({ apiUrl: 'x', token: 't', agentId: 'guard-A', agentKey: null }) };
    assert.equal(await check({ files: ['a.php'] }, { ...noKey, env: {} }), 0);
    assert.match(logs.join('\n'), /falta AGILEFORGE_AGENT_KEY/);
    // Sin archivos no llama al panel
    assert.equal(await check({ files: [] }, { ...base, call: () => assert.fail('no debe llamar') }), 0);
  } finally {
    console.error = orig;
  }

  // Ruta del hook: relativa a la raíz si el script está dentro del repositorio, absoluta si no
  const root = path.resolve('/repo');
  assert.equal(hookCommand(path.join(root, 'bin', 'guard-leases.mjs'), root), 'node "$(git rev-parse --show-toplevel)/bin/guard-leases.mjs" || exit 1');
  const outside = hookCommand(path.resolve('/otro/guard-leases.mjs'), root);
  assert.match(outside, /^node ".*otro\/guard-leases\.mjs" \|\| exit 1$/);
});

test('Guard CLI: --install fija agileforge.project desde AGILEFORGE_PROJECT', () => {
  const { dir, g } = tmpRepo();
  try {
    const r = guard(['--install'], { cwd: dir, env: { AGILEFORGE_PROJECT: 'proyecto-x' } });
    assert.equal(r.code, 0, r.out);
    assert.equal(g('config', '--get', 'agileforge.project').stdout.trim(), 'proyecto-x');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
