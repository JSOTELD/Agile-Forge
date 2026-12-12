// Worktree por historia (bin/worktree.mjs + POST tasks/{id}/git con clear): solo historias tomadas por el propio
// agente, enlace rama/worktree en git_meta, config por worktree, hook del guard y limpieza al quitarlo.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { api, newTask, agentKey, BASE, TOKEN, ROOT } from './helpers.mjs';

const ROLE = 'backend_architect';
const A = { role_key: ROLE, client: 'claude-code', agent_id: 'wt-A' };
const B = { role_key: ROLE, client: 'gemini-cli', agent_id: 'wt-B' };
const CLI = path.join(ROOT, 'bin', 'worktree.mjs');

function wt(args, { agent = null, cwd } = {}) {
  const e = { ...process.env, AGILEFORGE_API_URL: `${BASE}/api`, AGILEFORGE_API_TOKEN: TOKEN };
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
  const hooks = g('rev-parse', '--git-path', 'hooks').stdout.trim();
  const hook = fs.readFileSync(path.resolve(dir, hooks, 'pre-commit'), 'utf8');
  assert.match(hook, /guard-leases\.mjs/);

  let meta = await getMeta(t.id);
  assert.equal(meta.branch, branch);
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
