#!/usr/bin/env node
/**
 * Un git worktree y un PR borrador por historia.
 *
 *   npm run worktree -- create US-12 [--base main] [--dir ../wt-US-12]
 *       Crea la rama story/us-12 en su propio worktree y la enlaza a la historia (link_git: branch + worktree_path).
 *       Cada agente trabaja en su carpeta: no se pisan los cambios sin commitear de otro.
 *   npm run worktree -- pr US-12
 *       Sube la rama y abre un PR en BORRADOR con gh; lo enlaza a la historia (pr_url, pr_draft: true).
 *   npm run worktree -- ready US-12
 *       Si QA aprobó la historia (git_meta.pr_ready), saca el PR de borrador con gh pr ready.
 *   npm run worktree -- remove US-12 [--force]
 *       Quita el worktree (la rama se conserva).
 *
 * Requiere git; pr y ready requieren además GitHub CLI (gh) autenticado.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadConnection, call } from './lib/af-api.mjs';

const [cmd, rawId, ...rest] = process.argv.slice(2);
const opt = (f) => {
  const i = rest.indexOf(f);
  return i >= 0 && rest[i + 1] && !rest[i + 1].startsWith('--') ? rest[i + 1] : null;
};

function die(msg, code = 1) {
  console.error(`✗ ${msg}`);
  process.exit(code);
}

function run(bin, args, { allowFail = false, cwd } = {}) {
  const r = spawnSync(bin, args, { encoding: 'utf8', cwd });
  if (r.error) {
    if (allowFail) return { ok: false, out: '', err: r.error.message };
    die(`${bin} no está disponible (${r.error.code || r.error.message}).`);
  }
  const res = { ok: r.status === 0, out: (r.stdout || '').trim(), err: (r.stderr || '').trim() };
  if (!res.ok && !allowFail) die(`${bin} ${args.join(' ')}\n  ${res.err || res.out}`);
  return res;
}

const USAGE = 'Uso: npm run worktree -- <create|pr|ready|remove> <ID-historia> [opciones]';
if (!cmd || !['create', 'pr', 'ready', 'remove'].includes(cmd)) die(USAGE);
if (!rawId || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/.test(rawId)) die(`ID de historia inválido. ${USAGE}`);

const id = rawId;
const branch = `story/${id.toLowerCase()}`;
const top = run('git', ['rev-parse', '--show-toplevel']).out;
const conn = loadConnection();

async function getTask() {
  const r = await call(conn, 'GET', `tasks/${encodeURIComponent(id)}`);
  if (r.status === 404) die(`La historia ${id} no existe en el tablero.`);
  if (r.status !== 200) die(`No se pudo leer ${id}: ${r.error}`);
  return r.json.task;
}

async function linkGit(meta) {
  const r = await call(conn, 'POST', `tasks/${encodeURIComponent(id)}/git`, { client: 'cli', ...meta });
  if (r.status !== 200) die(`link_git falló: ${r.error}`);
}

function gitMeta(task) {
  const m = task.git_meta ?? task.git ?? task.git_meta_json ?? {};
  return typeof m === 'string' ? JSON.parse(m || '{}') : m;
}

async function create() {
  const task = await getTask();
  const dir = path.resolve(top, opt('--dir') || path.join('..', `wt-${id}`));
  if (fs.existsSync(dir)) die(`Ya existe ${dir}. Usa --dir para otra carpeta o: npm run worktree -- remove ${id}`);
  const base = opt('--base') || run('git', ['rev-parse', '--abbrev-ref', 'HEAD']).out;
  const exists = run('git', ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`], { allowFail: true }).ok;
  if (exists) run('git', ['worktree', 'add', dir, branch]);
  else run('git', ['worktree', 'add', '-b', branch, dir, base]);
  await linkGit({ branch, worktree_path: dir });
  console.log(`✓ ${id} — ${task.title}`);
  console.log(`  worktree: ${dir}`);
  console.log(`  rama:     ${branch}${exists ? ' (existente)' : ` (desde ${base})`}`);
  console.log(`  Siguiente: trabaja en esa carpeta, haz commit y ejecuta npm run worktree -- pr ${id}`);
}

async function pr() {
  const task = await getTask();
  const meta = gitMeta(task);
  if (meta.pr_url) {
    console.log(`· ${id} ya tiene PR: ${meta.pr_url}`);
    return;
  }
  const cwd = meta.worktree_path && fs.existsSync(meta.worktree_path) ? meta.worktree_path : top;
  run('git', ['push', '-u', 'origin', branch], { cwd });
  const body = [
    `Historia ${id}: ${task.title}`,
    '',
    task.user_story ? `**Historia:** ${task.user_story}` : '',
    task.dod ? `**DoD:** ${task.dod}` : '',
    '',
    'PR en borrador: AgileForge lo marca listo cuando QA aprueba la historia (npm run worktree -- ready).',
  ].filter((l, i, a) => l !== '' || a[i - 1] !== '').join('\n');
  const out = run('gh', ['pr', 'create', '--draft', '--head', branch, '--title', `${id}: ${task.title}`.slice(0, 250), '--body', body], { cwd }).out;
  const url = (out.match(/https?:\/\/\S+/) || [])[0];
  if (!url) die(`gh no devolvió la URL del PR:\n  ${out}`);
  await linkGit({ pr_url: url, pr_draft: true });
  console.log(`✓ PR borrador enlazado a ${id}: ${url}`);
}

async function ready() {
  const task = await getTask();
  const meta = gitMeta(task);
  if (!meta.pr_url) die(`${id} no tiene PR enlazado. Ejecuta antes: npm run worktree -- pr ${id}`);
  if (!meta.pr_ready) die(`QA todavía no aprobó ${id}: el PR sigue en borrador.`, 2);
  run('gh', ['pr', 'ready', meta.pr_url]);
  console.log(`✓ PR listo para revisión: ${meta.pr_url} (aprobado por ${meta.pr_ready_by || 'QA'})`);
}

async function remove() {
  const task = await getTask();
  const meta = gitMeta(task);
  const dir = meta.worktree_path || path.resolve(top, '..', `wt-${id}`);
  run('git', ['worktree', 'remove', ...(rest.includes('--force') ? ['--force'] : []), dir]);
  console.log(`✓ Worktree quitado: ${dir} (la rama ${branch} se conserva)`);
}

await ({ create, pr, ready, remove })[cmd]();
