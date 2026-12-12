// Worktree por historia (bin/worktree.mjs + POST tasks/{id}/git con clear): solo historias tomadas por el propio
// agente, enlace rama/worktree en git_meta, config por worktree, hook del guard y limpieza al quitarlo.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { api, action, newTask, agentKey, BASE, TOKEN, ROOT } from './helpers.mjs';

const ROLE = 'backend_architect';
const A = { role_key: ROLE, client: 'claude-code', agent_id: 'wt-A' };
const B = { role_key: ROLE, client: 'gemini-cli', agent_id: 'wt-B' };
const CLI = path.join(ROOT, 'bin', 'worktree.mjs');

function wt(args, { agent = null, cwd, gh } = {}) {
  const e = { ...process.env, AGILEFORGE_API_URL: `${BASE}/api`, AGILEFORGE_API_TOKEN: TOKEN };
  delete e.AGILEFORGE_GH;
  if (gh) e.AGILEFORGE_GH = gh;
  delete e.AGILEFORGE_AGENT_ID;
  delete e.AGILEFORGE_AGENT_KEY;
  if (agent) {
    e.AGILEFORGE_AGENT_ID = agent;
    e.AGILEFORGE_AGENT_KEY = agentKey(agent);
  }
  const r = spawnSync(process.execPath, [CLI, ...args], { cwd, env: e, encoding: 'utf8' });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
}

/** Repo temporal con un commit (git worktree add necesita una base). */
function tmpRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'af-wt-'));
  const g = (...a) => spawnSync('git', a, { cwd: dir, encoding: 'utf8' });
  assert.equal(g('init', '-q').status, 0);
  g('config', 'user.email', 'wt@example.test');
  g('config', 'user.name', 'wt');
  fs.writeFileSync(path.join(dir, 'README.md'), 'x\n');
  g('add', '.');
  assert.equal(g('commit', '-qm', 'init').status, 0);
  return { dir, g };
}

/** gh falso: registra cada llamada (args y stdin) en un log y responde según el modo. */
function fakeGh(mode = 'new') {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'af-gh-'));
  const log = path.join(d, 'log.jsonl');
  const file = path.join(d, 'gh.mjs');
  fs.writeFileSync(file, `import fs from 'node:fs';
const args = process.argv.slice(2);
let input = '';
try { if (args.includes('-')) input = fs.readFileSync(0, 'utf8'); } catch {}
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ args, input }) + '\\n');
const mode = ${JSON.stringify(mode)};
if (args[0] === 'pr' && args[1] === 'list') {
  const head = args[args.indexOf('--head') + 1];
  console.log(JSON.stringify(mode === 'existing' && head.startsWith('story/') ? [{ url: 'https://github.com/o/r/pull/77', isDraft: true, state: 'OPEN' }] : []));
  process.exit(0);
}
if (args[0] === 'pr' && args[1] === 'view') {
  if (mode === 'ready') { console.log(JSON.stringify({ isDraft: true })); process.exit(0); }
  if (mode === 'ready-sha') { console.log(JSON.stringify({ isDraft: true, state: 'OPEN', headRefOid: process.env.AF_FAKE_HEAD || '' })); process.exit(0); }
  if (mode === 'not-draft') { console.log(JSON.stringify({ isDraft: false, state: 'OPEN', headRefOid: process.env.AF_FAKE_HEAD || '' })); process.exit(0); }
  if (mode === 'closed') { console.log(JSON.stringify({ isDraft: true, state: 'CLOSED', headRefOid: process.env.AF_FAKE_HEAD || '' })); process.exit(0); }
  console.error('no pull requests found'); process.exit(1);
}
if (args[0] === 'pr' && args[1] === 'create') { console.log('Creating draft...\\nhttps://github.com/o/r/pull/42'); process.exit(0); }
if (args[0] === 'pr' && args[1] === 'ready') { process.exit(0); }
process.exit(0);
`);
  const calls = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
  return { file, calls };
}

/** Repo con un remoto origin desnudo, para que git push funcione sin red. */
function repoWithOrigin() {
  const r = tmpRepo();
  const bare = fs.mkdtempSync(path.join(os.tmpdir(), 'af-wt-origin-'));
  assert.equal(spawnSync('git', ['init', '-q', '--bare', bare]).status, 0);
  r.g('remote', 'add', 'origin', bare);
  return r;
}

const gitIn = (cwd, ...a) => spawnSync('git', a, { cwd, encoding: 'utf8' });

const getMeta = async (id) => (await api('GET', `tasks/${id}`, undefined, undefined, { client: 'web' })).json.task.git_meta || {};

test('Worktree: --help y opciones desconocidas', () => {
  const { dir } = tmpRepo();
  const h = wt(['--help'], { cwd: dir });
  assert.equal(h.code, 0, h.out);
  assert.match(h.out, /create US-12/);
  const bad = wt(['create', 'US-1', '--nope'], { cwd: dir });
  assert.equal(bad.code, 1);
  assert.match(bad.out, /Opción desconocida/);
});

test('Worktree: no se crea sobre una historia sin tomar ni sobre la de otro agente', async () => {
  const { dir, g } = tmpRepo();
  const t = await newTask();
  const free = wt(['create', t.id, '--dir', path.join(dir, '..', `wt-free-${t.id}`)], { agent: A.agent_id, cwd: dir });
  assert.equal(free.code, 2, free.out);
  assert.match(free.out, /tómala antes/);

  assert.equal((await api('POST', `tasks/${t.id}/claim`, A)).status, 200);
  const other = wt(['create', t.id, '--dir', path.join(dir, '..', `wt-other-${t.id}`)], { agent: B.agent_id, cwd: dir });
  assert.equal(other.code, 2, other.out);
  assert.match(other.out, /otro agente/);
  assert.equal(g('worktree', 'list').stdout.trim().split('\n').length, 1, 'no debe quedar ningún worktree');
});

test('Worktree: create enlaza rama, worktree, config y hook; remove limpia worktree_path', async () => {
  const { dir, g } = tmpRepo();
  const t = await newTask();
  assert.equal((await api('POST', `tasks/${t.id}/claim`, A)).status, 200);
  const wdir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'af-wt-dst-')), `wt-${t.id}`);

  const c = wt(['create', t.id, '--dir', wdir], { agent: A.agent_id, cwd: dir });
  assert.equal(c.code, 0, c.out);
  assert.ok(fs.existsSync(wdir));
  const branch = `story/${t.id.toLowerCase()}`;
  assert.equal(spawnSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: wdir, encoding: 'utf8' }).stdout.trim(), branch);
  assert.equal(spawnSync('git', ['config', 'agileforge.task'], { cwd: wdir, encoding: 'utf8' }).stdout.trim(), t.id);
  // La config es por worktree: el repo principal no hereda la historia
  assert.equal(g('config', 'agileforge.task').stdout.trim(), '');
  assert.equal(gitIn(wdir, 'config', 'agileforge.project').stdout.trim() !== '', true, 'el proyecto queda fijado en el worktree');
  // El hook vive en el worktree (core.hooksPath por worktree): el repo principal no lo tiene
  const wHooks = gitIn(wdir, 'config', 'core.hooksPath').stdout.trim();
  assert.ok(wHooks, c.out);
  assert.match(fs.readFileSync(path.join(wHooks, 'pre-commit'), 'utf8'), /guard-leases\.mjs/);
  assert.equal(g('config', 'core.hooksPath').stdout.trim(), '', 'el principal no hereda core.hooksPath');
  const mainHooks = g('rev-parse', '--git-path', 'hooks').stdout.trim();
  assert.ok(!fs.existsSync(path.resolve(dir, mainHooks, 'pre-commit')), 'el repo principal no recibe el guard');

  let meta = await getMeta(t.id);
  assert.equal(meta.branch, branch);
  assert.ok(meta.base, 'la base queda guardada');
  assert.equal(path.resolve(meta.worktree_path), path.resolve(wdir));

  const st = wt(['status', t.id], { agent: A.agent_id, cwd: dir });
  assert.equal(st.code, 0, st.out);
  assert.match(st.out, new RegExp(branch.replace('/', '\\/')));

  const r = wt(['remove', t.id, '--force'], { agent: A.agent_id, cwd: dir });
  assert.equal(r.code, 0, r.out);
  assert.ok(!fs.existsSync(wdir));
  meta = await getMeta(t.id);
  assert.equal(meta.worktree_path, undefined, 'worktree_path debe borrarse');
  assert.equal(meta.branch, branch, 'la rama sigue enlazada');
});

test('Worktree: los hooks de husky se ejecutan en su sitio; la rama no se comparte entre IDs que solo difieren en mayúsculas', async () => {
  const { dir, g } = tmpRepo();
  // husky v9: core.hooksPath=.husky/_ y cada hook carga su ayudante con dirname "$0"; el script real vive en .husky/
  const mark = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'af-husky-')), 'ran').replace(/\\/g, '/');
  fs.mkdirSync(path.join(dir, '.husky', '_'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.husky', '_', 'h'), '#!/bin/sh\nn=$(basename "$0")\ns=$(dirname "$(dirname "$0")")/$n\n[ -f "$s" ] || exit 0\nsh -e "$s" "$@"\n', { mode: 0o755 });
  fs.writeFileSync(path.join(dir, '.husky', '_', 'post-commit'), '#!/bin/sh\n. "$(dirname "$0")/h"\n', { mode: 0o755 });
  fs.writeFileSync(path.join(dir, '.husky', 'post-commit'), `echo husky > "${mark}"\n`);
  assert.equal(g('config', 'core.hooksPath', '.husky/_').status, 0);

  const t = await newTask();
  assert.equal((await api('POST', `tasks/${t.id}/claim`, A)).status, 200);
  const wdir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'af-wt-dst-')), `wt-${t.id}`);
  const c = wt(['create', t.id, '--dir', wdir], { agent: A.agent_id, cwd: dir });
  assert.equal(c.code, 0, c.out);
  assert.match(c.out, /extensions\.worktreeConfig/, 'avisa de que activa la config por worktree');
  assert.match(c.out, /enlazados: post-commit/);
  const hooks = gitIn(wdir, 'config', 'core.hooksPath').stdout.trim();
  assert.ok(!fs.existsSync(path.join(hooks, 'h')), 'los ayudantes de husky no se copian');
  // El envoltorio ejecuta el hook en .husky/_: su ayudante encuentra .husky/post-commit
  const run = gitIn(wdir, 'hook', 'run', 'post-commit');
  assert.equal(run.status, 0, run.stderr);
  assert.equal(fs.readFileSync(mark, 'utf8').trim(), 'husky');
  assert.equal(g('config', 'core.hooksPath').stdout.trim(), '.husky/_', 'el principal conserva su core.hooksPath');
  assert.equal(g('config', `branch.story/${t.id.toLowerCase()}.agileforgeTask`).stdout.trim(), t.id, 'la rama queda marcada');

  // Otra historia cuyo ID solo difiere en mayúsculas no hereda la rama ajena
  const t2 = await newTask();
  assert.equal((await api('POST', `tasks/${t2.id}/claim`, A)).status, 200);
  // Colisión: la rama story/<id> ya está marcada por una historia con el mismo ID en otras mayúsculas
  const b2 = `story/${t2.id.toLowerCase()}`;
  g('branch', b2);
  g('config', `branch.${b2}.agileforgeTask`, t2.id.toLowerCase() === t2.id ? `${t2.id}X` : t2.id.toLowerCase());
  const col = wt(['create', t2.id, '--dir', path.join(path.dirname(wdir), 'col'), '--no-hook'], { agent: A.agent_id, cwd: dir });
  assert.equal(col.code, 1, col.out);
  assert.match(col.out, /es de la historia/);
  assert.ok(!fs.existsSync(path.join(path.dirname(wdir), 'col')));
});

test('Worktree pr: --remote inexistente falla sin tocar gh; el remoto de la base se respeta', async () => {
  const { dir, g } = repoWithOrigin();
  const t = await newTask();
  assert.equal((await api('POST', `tasks/${t.id}/claim`, A)).status, 200);
  const wdir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'af-wt-dst-')), `wt-${t.id}`);
  assert.equal(wt(['create', t.id, '--dir', wdir, '--no-hook'], { agent: A.agent_id, cwd: dir }).code, 0);
  const gh = fakeGh('new');
  const bad = wt(['pr', t.id, '--remote', 'nope'], { agent: A.agent_id, cwd: dir, gh: gh.file });
  assert.equal(bad.code, 1, bad.out);
  assert.match(bad.out, /remoto 'nope' no existe/);
  assert.equal(gh.calls().length, 0);

  // La base sigue a 'fork': la rama se sube a ese remoto, no a origin
  const fork = fs.mkdtempSync(path.join(os.tmpdir(), 'af-wt-fork-'));
  assert.equal(spawnSync('git', ['init', '-q', '--bare', fork]).status, 0);
  g('remote', 'add', 'fork', fork);
  const base = (await getMeta(t.id)).base;
  g('config', `branch.${base}.remote`, 'fork');
  const p = wt(['pr', t.id], { agent: A.agent_id, cwd: dir, gh: gh.file });
  assert.equal(p.code, 0, p.out);
  const branch = `story/${t.id.toLowerCase()}`;
  assert.equal(spawnSync('git', ['--git-dir', fork, 'rev-parse', '--verify', '--quiet', `refs/heads/${branch}`]).status, 0, 'la rama llega a fork');
  assert.ok(gh.calls().some((c) => c.args[1] === 'list' && c.args.includes('--head')), 'busca el PR por rama de cabecera');
});

test('Worktree: --no-hook no instala el guard', async () => {
  const { dir, g } = tmpRepo();
  const t = await newTask();
  assert.equal((await api('POST', `tasks/${t.id}/claim`, A)).status, 200);
  const wdir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'af-wt-dst-')), `wt-${t.id}`);
  const c = wt(['create', t.id, '--dir', wdir, '--no-hook'], { agent: A.agent_id, cwd: dir });
  assert.equal(c.code, 0, c.out);
  assert.match(c.out, /no instalado/);
  const hooks = g('rev-parse', '--git-path', 'hooks').stdout.trim();
  assert.ok(!fs.existsSync(path.resolve(dir, hooks, 'pre-commit')));
  assert.equal(gitIn(wdir, 'config', 'core.hooksPath').stdout.trim(), '');
});

test('Worktree: rama existente, --base inválida y rollback si el tablero rechaza el enlace', async () => {
  const { dir, g } = tmpRepo();
  const t = await newTask();
  assert.equal((await api('POST', `tasks/${t.id}/claim`, A)).status, 200);
  const branch = `story/${t.id.toLowerCase()}`;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'af-wt-dst-'));

  const badBase = wt(['create', t.id, '--dir', path.join(root, 'a'), '--base', 'no-existe'], { agent: A.agent_id, cwd: dir });
  assert.equal(badBase.code, 1, badBase.out);
  assert.match(badBase.out, /no existe/);

  // Rama ya creada: se reutiliza sin -b
  assert.equal(g('branch', branch).status, 0);
  const c = wt(['create', t.id, '--dir', path.join(root, 'b'), '--no-hook'], { agent: A.agent_id, cwd: dir });
  assert.equal(c.code, 0, c.out);
  assert.equal(gitIn(path.join(root, 'b'), 'rev-parse', '--abbrev-ref', 'HEAD').stdout.trim(), branch);
  assert.equal(wt(['remove', t.id, '--force'], { agent: A.agent_id, cwd: dir }).code, 0);

  // El tablero rechaza el enlace (historia de otro agente tras reasignarla): se deshace worktree y rama nueva
  const t2 = await newTask();
  assert.equal((await api('POST', `tasks/${t2.id}/claim`, A)).status, 200);
  const e = { ...process.env, AGILEFORGE_API_URL: `${BASE}/api`, AGILEFORGE_API_TOKEN: TOKEN, AGILEFORGE_AGENT_ID: A.agent_id, AGILEFORGE_AGENT_KEY: 'clave-mala' };
  const rb = spawnSync(process.execPath, [CLI, 'create', t2.id, '--dir', path.join(root, 'c')], { cwd: dir, env: e, encoding: 'utf8' });
  assert.notEqual(rb.status, 0, `${rb.stdout}${rb.stderr}`);
  assert.ok(!fs.existsSync(path.join(root, 'c')), 'el worktree se deshace');
  assert.equal(g('branch', '--list', `story/${t2.id.toLowerCase()}`).stdout.trim(), '', 'la rama recién creada se borra');
});

test('Worktree: remove no toca una carpeta que no es el worktree de la historia', async () => {
  const { dir } = tmpRepo();
  const t = await newTask();
  assert.equal((await api('POST', `tasks/${t.id}/claim`, A)).status, 200);
  const other = fs.mkdtempSync(path.join(os.tmpdir(), 'af-wt-ajena-'));
  fs.writeFileSync(path.join(other, 'importante.txt'), 'no borrar');
  assert.equal((await api('POST', `tasks/${t.id}/git`, { ...A, worktree_path: other })).status, 200);
  const r = wt(['remove', t.id, '--force'], { agent: A.agent_id, cwd: dir });
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /no es un worktree/);
  assert.ok(fs.existsSync(path.join(other, 'importante.txt')));

  // Tampoco el repositorio principal
  assert.equal((await api('POST', `tasks/${t.id}/git`, { ...A, worktree_path: dir })).status, 200);
  const main = wt(['remove', t.id, '--force'], { agent: A.agent_id, cwd: dir });
  assert.equal(main.code, 1, main.out);
  assert.ok(fs.existsSync(path.join(dir, 'README.md')));
});

test('Worktree pr: borrador con --base y cuerpo por stdin; reutiliza un PR existente; ready exige el mismo PR', async () => {
  const { dir } = repoWithOrigin();
  const t = await newTask();
  assert.equal((await api('POST', `tasks/${t.id}/claim`, A)).status, 200);
  const wdir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'af-wt-dst-')), `wt-${t.id}`);
  assert.equal(wt(['create', t.id, '--dir', wdir, '--no-hook'], { agent: A.agent_id, cwd: dir }).code, 0);
  const base = (await getMeta(t.id)).base;
  assert.ok(base);

  // Otro agente no puede abrir el PR de la historia
  const gh = fakeGh('new');
  const deny = wt(['pr', t.id], { agent: B.agent_id, cwd: dir, gh: gh.file });
  assert.equal(deny.code, 2, deny.out);
  assert.equal(gh.calls().length, 0);

  const p = wt(['pr', t.id], { agent: A.agent_id, cwd: dir, gh: gh.file });
  assert.equal(p.code, 0, p.out);
  const create = gh.calls().find((c) => c.args[1] === 'create');
  assert.ok(create, JSON.stringify(gh.calls()));
  assert.ok(create.args.includes('--draft'));
  assert.deepEqual(create.args.slice(create.args.indexOf('--base'), create.args.indexOf('--base') + 2), ['--base', base]);
  assert.ok(create.args.includes('--body-file'));
  assert.match(create.input, new RegExp(t.id));
  let meta = await getMeta(t.id);
  assert.equal(meta.pr_url, 'https://github.com/o/r/pull/42');
  assert.equal(meta.pr_draft, true);

  // ready sin aprobación de QA: no toca gh
  const early = wt(['ready', t.id], { agent: A.agent_id, cwd: dir, gh: fakeGh('ready').file });
  assert.equal(early.code, 2, early.out);

  // PR existente en GitHub: se enlaza ese y no se crea otro
  const t2 = await newTask();
  assert.equal((await api('POST', `tasks/${t2.id}/claim`, A)).status, 200);
  const w2 = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'af-wt-dst-')), `wt-${t2.id}`);
  assert.equal(wt(['create', t2.id, '--dir', w2, '--no-hook'], { agent: A.agent_id, cwd: dir }).code, 0);
  const gh2 = fakeGh('existing');
  const p2 = wt(['pr', t2.id], { agent: A.agent_id, cwd: dir, gh: gh2.file });
  assert.equal(p2.code, 0, p2.out);
  assert.ok(!gh2.calls().some((c) => c.args[1] === 'create'), 'no se crea un segundo PR');
  meta = await getMeta(t2.id);
  assert.equal(meta.pr_url, 'https://github.com/o/r/pull/77');
});

test('PR listo: cambiar pr_url o branch revoca pr_ready; link_git de otro agente da 403', async () => {
  const t = await newTask();
  assert.equal((await api('POST', `tasks/${t.id}/claim`, A)).status, 200);
  assert.equal((await api('POST', `tasks/${t.id}/git`, { ...A, branch: 'story/z', pr_url: 'https://github.com/o/r/pull/5', pr_draft: true })).status, 200);
  const other = await api('POST', `tasks/${t.id}/git`, { ...B, pr_url: 'https://github.com/o/r/pull/6' });
  assert.equal(other.status, 403, other.text);
  // El panel completa la historia (firma humana): pr_ready con la URL aprobada
  const done = await action('update_task_status', { task_id: t.id, status: 'completada', client: 'web' });
  assert.equal(done.status, 200, done.text);
  let meta = await getMeta(t.id);
  assert.equal(meta.pr_ready, true, JSON.stringify(meta));
  assert.equal(meta.pr_ready_url, 'https://github.com/o/r/pull/5');
  // Cambiar el PR revoca la marca: QA aprobó otro
  const ch = await api('POST', `tasks/${t.id}/git`, { client: 'web', pr_url: 'https://github.com/o/r/pull/9' });
  assert.equal(ch.status, 200, ch.text);
  meta = await getMeta(t.id);
  assert.equal(meta.pr_ready, false, JSON.stringify(meta));
  assert.equal(meta.pr_ready_url, undefined);

  // Completada otra vez y devuelta a revisión: también se revoca
  const t2 = await newTask();
  assert.equal((await api('POST', `tasks/${t2.id}/claim`, A)).status, 200);
  assert.equal((await api('POST', `tasks/${t2.id}/git`, { ...A, pr_url: 'https://github.com/o/r/pull/8', pr_draft: true })).status, 200);
  assert.equal((await action('update_task_status', { task_id: t2.id, status: 'completada', client: 'web' })).status, 200);
  assert.equal((await getMeta(t2.id)).pr_ready, true);
  const back = await action('update_task_status', { task_id: t2.id, status: 'revision', client: 'web' });
  assert.equal(back.status, 200, back.text);
  assert.equal((await getMeta(t2.id)).pr_ready, false);
});

test('Worktree ready: saca el PR de borrador; se niega con commits no aprobados; PR ya listo', async () => {
  const link = (t, body) => api('POST', `tasks/${t.id}/git`, { ...A, ...body });
  const complete = (t) => action('update_task_status', { task_id: t.id, status: 'completada', client: 'web' });

  // Camino feliz: completada con el commit enlazado; gh pr view da esa cabeza
  const t = await newTask();
  assert.equal((await api('POST', `tasks/${t.id}/claim`, A)).status, 200);
  assert.equal((await link(t, { pr_url: 'https://github.com/o/r/pull/11', pr_draft: true, commit_sha: 'a'.repeat(40) })).status, 200);
  assert.equal((await complete(t)).status, 200);
  let meta = await getMeta(t.id);
  assert.equal(meta.pr_ready_sha, 'a'.repeat(40));
  process.env.AF_FAKE_HEAD = 'a'.repeat(40);
  const gh = fakeGh('ready-sha');
  const ok = wt(['ready', t.id], { agent: A.agent_id, gh: gh.file });
  assert.equal(ok.code, 0, ok.out);
  assert.ok(gh.calls().some((c) => c.args[1] === 'ready' && c.args[2] === 'https://github.com/o/r/pull/11'));
  assert.equal((await getMeta(t.id)).pr_draft, false);

  // El PR recibió commits después de aprobar: no se saca de borrador
  const t2 = await newTask();
  assert.equal((await api('POST', `tasks/${t2.id}/claim`, A)).status, 200);
  assert.equal((await link(t2, { pr_url: 'https://github.com/o/r/pull/12', pr_draft: true, commit_sha: 'b'.repeat(40) })).status, 200);
  assert.equal((await complete(t2)).status, 200);
  process.env.AF_FAKE_HEAD = 'c'.repeat(40);
  const gh2 = fakeGh('ready-sha');
  const moved = wt(['ready', t2.id], { agent: A.agent_id, gh: gh2.file });
  assert.equal(moved.code, 2, moved.out);
  assert.match(moved.out, /commits que QA no aprobó/);
  assert.ok(!gh2.calls().some((c) => c.args[1] === 'ready'), 'no ejecuta gh pr ready');
  delete process.env.AF_FAKE_HEAD;

  // Enlazar otro commit tras la aprobación revoca pr_ready (con el sha aprobado)
  assert.equal((await link(t2, { commit_sha: 'c'.repeat(40) })).status, 200);
  meta = await getMeta(t2.id);
  assert.equal(meta.pr_ready, false);
  assert.equal(meta.pr_ready_sha, undefined);

  // El PR ya no es borrador en GitHub: no llama a gh pr ready y el tablero se pone al día
  const t4 = await newTask();
  assert.equal((await api('POST', `tasks/${t4.id}/claim`, A)).status, 200);
  assert.equal((await link(t4, { pr_url: 'https://github.com/o/r/pull/15', pr_draft: true, commit_sha: 'd'.repeat(40) })).status, 200);
  assert.equal((await complete(t4)).status, 200);
  process.env.AF_FAKE_HEAD = 'd'.repeat(40);
  const gh4 = fakeGh('not-draft');
  const done = wt(['ready', t4.id], { agent: A.agent_id, gh: gh4.file });
  assert.equal(done.code, 0, done.out);
  assert.match(done.out, /ya estaba listo/);
  assert.ok(!gh4.calls().some((c) => c.args[1] === 'ready'));
  assert.equal((await getMeta(t4.id)).pr_draft, false);

  // PR cerrado en GitHub: no se da por listo
  const gh5 = fakeGh('closed');
  const t5 = await newTask();
  assert.equal((await api('POST', `tasks/${t5.id}/claim`, A)).status, 200);
  assert.equal((await link(t5, { pr_url: 'https://github.com/o/r/pull/16', pr_draft: true, commit_sha: 'd'.repeat(40) })).status, 200);
  assert.equal((await complete(t5)).status, 200);
  const closed = wt(['ready', t5.id], { agent: A.agent_id, gh: gh5.file });
  assert.equal(closed.code, 2, closed.out);
  assert.match(closed.out, /cerrado/);
  delete process.env.AF_FAKE_HEAD;

  // Sin commit aprobado o sin datos del PR: se niega en vez de sacarlo a ciegas
  const t6 = await newTask();
  assert.equal((await api('POST', `tasks/${t6.id}/claim`, A)).status, 200);
  assert.equal((await link(t6, { pr_url: 'https://github.com/o/r/pull/17', pr_draft: true })).status, 200);
  assert.equal((await complete(t6)).status, 200);
  const gh6 = fakeGh('ready-sha');
  const nosha = wt(['ready', t6.id], { agent: A.agent_id, gh: gh6.file });
  assert.equal(nosha.code, 2, nosha.out);
  assert.match(nosha.out, /sin commit enlazado/);
  assert.ok(!gh6.calls().some((c) => c.args[1] === 'ready'));
  const gh7 = fakeGh('new'); // gh pr view falla
  const blind = wt(['ready', t.id], { agent: A.agent_id, gh: gh7.file });
  assert.equal(blind.code, 2, blind.out);
  assert.match(blind.out, /No se pudo leer el PR/);
  assert.ok(!gh7.calls().some((c) => c.args[1] === 'ready'));
});

test('Worktree ready: el commit aprobado es el entregado a revisión, no uno subido después', async () => {
  const t = await newTask();
  assert.equal((await api('POST', `tasks/${t.id}/claim`, A)).status, 200);
  assert.equal((await api('POST', `tasks/${t.id}/git`, { ...A, pr_url: 'https://github.com/o/r/pull/31', pr_draft: true, commit_sha: 'a'.repeat(40) })).status, 200);
  const ev = { files_changed: ['README.md'], tests_run: ['npm test: ok'], summary: 'Entrega con commit enlazado para fijar lo revisado' };
  assert.equal((await api('POST', `tasks/${t.id}/submit-review`, { ...A, evidence: ev })).status, 200);
  // Commit nuevo durante la revisión: no es lo que se revisó
  assert.equal((await api('POST', `tasks/${t.id}/git`, { ...A, commit_sha: 'e'.repeat(40) })).status, 200);
  assert.equal((await action('update_task_status', { task_id: t.id, status: 'completada', client: 'web' })).status, 200);
  const meta = await getMeta(t.id);
  assert.equal(meta.pr_ready_sha, 'a'.repeat(40), JSON.stringify(meta));
  process.env.AF_FAKE_HEAD = 'e'.repeat(40);
  const gh = fakeGh('ready-sha');
  const r = wt(['ready', t.id], { agent: A.agent_id, gh: gh.file });
  delete process.env.AF_FAKE_HEAD;
  assert.equal(r.code, 2, r.out);
  assert.match(r.out, /commits que QA no aprobó/);
  assert.ok(!gh.calls().some((c) => c.args[1] === 'ready'));
});

test('submit_for_review avisa del PR: rama sin PR o PR en borrador', async () => {
  const t = await newTask();
  assert.equal((await api('POST', `tasks/${t.id}/claim`, A)).status, 200);
  assert.equal((await api('POST', `tasks/${t.id}/git`, { ...A, branch: `story/${t.id.toLowerCase()}` })).status, 200);
  const ev = { files_changed: ['README.md'], tests_run: ['npm test: ok'], summary: 'Entrega de prueba con rama y sin PR enlazado' };
  let r = await api('POST', `tasks/${t.id}/submit-review`, { ...A, evidence: ev });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.pr_url, null);
  assert.match(r.json.pr_notice, /no tiene PR/);
  assert.match(r.json.pr_notice, new RegExp(`worktree -- pr ${t.id}`));

  const t2 = await newTask();
  assert.equal((await api('POST', `tasks/${t2.id}/claim`, A)).status, 200);
  assert.equal((await api('POST', `tasks/${t2.id}/git`, { ...A, pr_url: 'https://github.com/o/r/pull/21', pr_draft: true })).status, 200);
  r = await api('POST', `tasks/${t2.id}/submit-review`, { ...A, evidence: ev });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.pr_draft, true);
  assert.match(r.json.pr_notice, /en borrador/);
});

test('link_git clear: valida claves y no permite fijar y borrar el mismo campo', async () => {
  const t = await newTask();
  assert.equal((await api('POST', `tasks/${t.id}/git`, { ...A, branch: 'story/x', worktree_path: '/tmp/x' })).status, 200);
  const bad = await api('POST', `tasks/${t.id}/git`, { ...A, clear: ['secret'] });
  assert.equal(bad.status, 422);
  const both = await api('POST', `tasks/${t.id}/git`, { ...A, branch: 'story/y', clear: ['branch'] });
  assert.equal(both.status, 422);
  const notList = await api('POST', `tasks/${t.id}/git`, { ...A, clear: 'branch' });
  assert.equal(notList.status, 422);
  const ok = await api('POST', `tasks/${t.id}/git`, { ...A, clear: ['worktree_path'] });
  assert.equal(ok.status, 200, ok.text);
  assert.equal(ok.json.git_meta.worktree_path, undefined);
  assert.equal(ok.json.git_meta.branch, 'story/x');
});
