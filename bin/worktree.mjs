#!/usr/bin/env node
/**
 * Un git worktree y un PR borrador por historia.
 *
 *   npm run worktree -- create US-12 [--base main] [--dir ../wt-US-12] [--no-hook]
 *       Crea la rama story/us-12 en su propio worktree y la enlaza a la historia (link_git: branch + worktree_path).
 *       Fija `git config --worktree agileforge.task US-12` e instala el guard de reservas (pre-commit), así cada
 *       commit de esa carpeta se comprueba contra las reservas de la historia. La historia debe estar tomada
 *       (en_progreso) y, si se conoce el agente (AGILEFORGE_AGENT_ID), tomada por ese agente.
 *       Si el enlace con el tablero falla, deshace el worktree y la rama recién creada.
 *   npm run worktree -- pr US-12
 *       Sube la rama y abre un PR en BORRADOR con gh; lo enlaza a la historia (pr_url, pr_draft: true).
 *   npm run worktree -- ready US-12
 *       Si la historia está completada (git_meta.pr_ready), saca el PR de borrador con gh pr ready. Idempotente.
 *   npm run worktree -- status US-12
 *       Muestra rama, worktree, PR y si QA ya lo dio por listo (sin tocar nada).
 *   npm run worktree -- remove US-12 [--force]
 *       Quita el worktree y borra worktree_path de la historia (la rama se conserva).
 *
 * Requiere git; pr y ready requieren además GitHub CLI (gh) autenticado.
 * Códigos de salida: 0 bien, 1 error, 2 la historia no está en el estado necesario (no tomada, QA pendiente).
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConnection, call } from './lib/af-api.mjs';

const COMMANDS = ['create', 'pr', 'ready', 'status', 'remove'];
const USAGE = `Uso: npm run worktree -- <${COMMANDS.join('|')}> <ID-historia> [opciones]

  create US-12 [--base main] [--dir ../wt-US-12] [--no-hook]
  pr     US-12
  ready  US-12
  status US-12
  remove US-12 [--force]`;

class CliError extends Error {
  constructor(msg, code = 1) {
    super(msg);
    this.code = code;
  }
}
const fail = (msg, code = 1) => {
  throw new CliError(msg, code);
};

/** Interpreta argv: comando, ID y opciones conocidas. Lanza CliError ante opciones desconocidas. */
export function parseArgs(argv) {
  const out = { cmd: null, id: null, base: null, dir: null, force: false, hook: true, help: false };
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') out.help = true;
    else if (a === '--force') out.force = true;
    else if (a === '--no-hook') out.hook = false;
    else if (a === '--base' || a === '--dir') {
      const v = argv[i + 1];
      if (!v || v.startsWith('--')) fail(`${a} necesita un valor.\n${USAGE}`);
      out[a.slice(2)] = v;
      i++;
    } else if (a.startsWith('-')) fail(`Opción desconocida: ${a}\n${USAGE}`);
    else rest.push(a);
  }
  [out.cmd = null, out.id = null] = rest;
  if (rest.length > 2) fail(`Sobran argumentos: ${rest.slice(2).join(' ')}\n${USAGE}`);
  return out;
}

function run(bin, args, { allowFail = false, cwd } = {}) {
  const r = spawnSync(bin, args, { encoding: 'utf8', cwd });
  if (r.error) {
    if (allowFail) return { ok: false, out: '', err: r.error.message };
    fail(`${bin} no está disponible (${r.error.code || r.error.message}). Instálalo y vuelve a intentarlo.`);
  }
  const res = { ok: r.status === 0, out: (r.stdout || '').trim(), err: (r.stderr || '').trim() };
  if (!res.ok && !allowFail) fail(`${bin} ${args.join(' ')}\n  ${res.err || res.out}`);
  return res;
}

/** git_meta llega como objeto; si alguna versión antigua lo manda como texto, se parsea sin romper. */
export function gitMeta(task) {
  const m = task?.git_meta ?? task?.git ?? task?.git_meta_json ?? {};
  if (m && typeof m === 'object') return m;
  try {
    const parsed = JSON.parse(String(m || '{}'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

async function main(argv) {
  const o = parseArgs(argv);
  if (o.help) {
    console.log(USAGE);
    return 0;
  }
  if (!o.cmd || !COMMANDS.includes(o.cmd)) fail(USAGE);
  if (!o.id || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/.test(o.id)) fail(`ID de historia inválido. ${USAGE}`);

  const id = o.id;
  const branch = `story/${id.toLowerCase()}`;
  const topRes = run('git', ['rev-parse', '--show-toplevel'], { allowFail: true });
  if (!topRes.ok) fail('No estás dentro de un repositorio git. Entra en la carpeta del proyecto y repite.');
  const top = topRes.out;
  let conn;
  try {
    conn = loadConnection();
  } catch (e) {
    fail(e.message);
  }

  async function getTask() {
    const r = await call(conn, 'GET', `tasks/${encodeURIComponent(id)}`);
    if (r.status === 404) fail(`La historia ${id} no existe en el tablero.`);
    if (r.status !== 200 || !r.json?.task) fail(`No se pudo leer ${id}: ${r.error || 'respuesta vacía'}`);
    return r.json.task;
  }

  async function linkGit(meta) {
    const r = await call(conn, 'POST', `tasks/${encodeURIComponent(id)}/git`, { client: 'cli', ...meta });
    return r.status === 200 ? null : r.error || `HTTP ${r.status}`;
  }

  async function create() {
    const task = await getTask();
    if (task.status !== 'en_progreso') {
      fail(`${id} está en '${task.status}': tómala antes (claim_task) para trabajar en su worktree.`, 2);
    }
    const owner = task.locked_agent || null;
    if (conn.agentId && owner && owner !== conn.agentId) {
      fail(`${id} la tiene tomada otro agente: no se crea su worktree con tu identidad (${conn.agentId}).`, 2);
    }
    if (!conn.agentId) console.warn('! Sin AGILEFORGE_AGENT_ID: no se comprueba que la historia sea tuya.');

    const dir = path.resolve(top, o.dir || path.join('..', `wt-${id}`));
    if (fs.existsSync(dir)) fail(`Ya existe ${dir}. Usa --dir para otra carpeta o: npm run worktree -- remove ${id}`);
    const base = o.base || run('git', ['rev-parse', '--abbrev-ref', 'HEAD']).out;
    const exists = run('git', ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`], { allowFail: true }).ok;
    if (exists) run('git', ['worktree', 'add', dir, branch]);
    else run('git', ['worktree', 'add', '-b', branch, dir, base]);

    const rollback = (why) => {
      run('git', ['worktree', 'remove', '--force', dir], { allowFail: true });
      if (!exists) run('git', ['branch', '-D', branch], { allowFail: true });
      fail(`${why}\n  Se deshizo el worktree${exists ? '' : ' y la rama'}: no queda nada a medias.`);
    };

    const err = await linkGit({ branch, worktree_path: dir });
    if (err) rollback(`El tablero no aceptó el enlace (${err}).`);

    // Config por worktree: cada carpeta sabe su historia sin pisar a las demás
    const cfg = run('git', ['config', 'extensions.worktreeConfig', 'true'], { allowFail: true });
    const set = cfg.ok && run('git', ['config', '--worktree', 'agileforge.task', id], { cwd: dir, allowFail: true });
    if (!set || !set.ok) console.warn(`! No se pudo fijar agileforge.task en el worktree; usa AGILEFORGE_TASK_ID=${id}.`);

    let hook = 'no instalado (--no-hook)';
    if (o.hook) {
      const guard = path.join(path.dirname(fileURLToPath(import.meta.url)), 'guard-leases.mjs');
      const h = spawnSync(process.execPath, [guard, '--install'], { cwd: dir, encoding: 'utf8' });
      hook = h.status === 0 ? 'guard de reservas activo (pre-commit)' : `no se pudo instalar: ${(h.stderr || h.stdout || '').trim()}`;
    }

    console.log(`✓ ${id} — ${task.title}`);
    console.log(`  worktree: ${dir}`);
    console.log(`  rama:     ${branch}${exists ? ' (existente)' : ` (desde ${base})`}`);
    console.log(`  hook:     ${hook}`);
    console.log(`  Siguiente: trabaja en esa carpeta, haz commit y ejecuta npm run worktree -- pr ${id}`);
    return 0;
  }

  async function pr() {
    const task = await getTask();
    const meta = gitMeta(task);
    if (meta.pr_url) {
      console.log(`· ${id} ya tiene PR: ${meta.pr_url}`);
      return 0;
    }
    const cwd = meta.worktree_path && fs.existsSync(meta.worktree_path) ? meta.worktree_path : top;
    run('git', ['push', '-u', 'origin', branch], { cwd });
    const body = [
      `Historia ${id}: ${task.title}`,
      '',
      task.user_story ? `**Historia:** ${task.user_story}` : '',
      task.dod ? `**DoD:**\n${task.dod}` : '',
      '',
      'PR en borrador: AgileForge lo marca listo cuando QA aprueba la historia (npm run worktree -- ready).',
    ].filter((l, i, a) => l !== '' || a[i - 1] !== '').join('\n');
    const out = run('gh', ['pr', 'create', '--draft', '--head', branch, '--title', `${id}: ${task.title}`.slice(0, 250), '--body', body], { cwd }).out;
    const url = (out.match(/https?:\/\/\S+/) || [])[0];
    if (!url) fail(`gh no devolvió la URL del PR:\n  ${out}`);
    const err = await linkGit({ pr_url: url, pr_draft: true });
    if (err) fail(`PR creado (${url}) pero no se pudo enlazar a ${id}: ${err}. Enlázalo con link_git.`);
    console.log(`✓ PR borrador enlazado a ${id}: ${url}`);
    return 0;
  }

  async function ready() {
    const task = await getTask();
    const meta = gitMeta(task);
    if (!meta.pr_url) fail(`${id} no tiene PR enlazado. Ejecuta antes: npm run worktree -- pr ${id}`);
    if (!meta.pr_ready) fail(`${id} aún no está completada (aprobación de QA y, si aplica, firma humana): el PR sigue en borrador.`, 2);
    const view = run('gh', ['pr', 'view', meta.pr_url, '--json', 'isDraft'], { allowFail: true });
    let isDraft = true;
    try {
      isDraft = view.ok ? JSON.parse(view.out).isDraft !== false : true;
    } catch {
      isDraft = true;
    }
    if (!isDraft) {
      if (meta.pr_draft) await linkGit({ pr_url: meta.pr_url, pr_draft: false });
      console.log(`· El PR ya estaba listo para revisión: ${meta.pr_url}`);
      return 0;
    }
    run('gh', ['pr', 'ready', meta.pr_url]);
    const err = await linkGit({ pr_url: meta.pr_url, pr_draft: false });
    if (err) console.error(`⚠ PR listo en GitHub, pero el tablero no se actualizó: ${err}`);
    console.log(`✓ PR listo para revisión: ${meta.pr_url} (aprobado por ${meta.pr_ready_by || 'QA'})`);
    return 0;
  }

  async function status() {
    const task = await getTask();
    const meta = gitMeta(task);
    const missing = meta.worktree_path && !fs.existsSync(meta.worktree_path) ? ' (no existe en este equipo)' : '';
    console.log(`${id} — ${task.title} [${task.status}]`);
    console.log(`  rama:     ${meta.branch || '—'}`);
    console.log(`  worktree: ${meta.worktree_path || '—'}${missing}`);
    console.log(`  PR:       ${meta.pr_url || '—'}${meta.pr_url ? (meta.pr_ready ? ' (completada: listo)' : ' (borrador)') : ''}`);
    return 0;
  }

  async function remove() {
    const task = await getTask();
    const meta = gitMeta(task);
    const dir = meta.worktree_path || path.resolve(top, '..', `wt-${id}`);
    if (fs.existsSync(dir)) run('git', ['worktree', 'remove', ...(o.force ? ['--force'] : []), dir]);
    else run('git', ['worktree', 'prune'], { allowFail: true });
    if (meta.worktree_path) {
      const err = await linkGit({ clear: ['worktree_path'] });
      if (err) console.warn(`! Worktree quitado, pero el tablero conserva worktree_path (${err}).`);
    }
    console.log(`✓ Worktree quitado: ${dir} (la rama ${branch} se conserva)`);
    return 0;
  }

  return ({ create, pr, ready, status, remove })[o.cmd]();
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code ?? 0),
    (e) => {
      console.error(`✗ ${e instanceof CliError ? e.message : `Error inesperado: ${e?.message || e}`}`);
      process.exit(e instanceof CliError ? e.code : 1);
    },
  );
}
