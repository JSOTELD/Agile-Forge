#!/usr/bin/env node
/**
 * Un git worktree y un PR borrador por historia.
 *
 *   npm run worktree -- create US-12 [--base main] [--dir ../wt-US-12] [--no-hook]
 *       Crea la rama story/us-12 en su propio worktree y la enlaza a la historia (link_git: branch + worktree_path).
 *       Fija `git config --worktree agileforge.task US-12` y `agileforge.project`, y apunta core.hooksPath del
 *       worktree a una carpeta propia (dentro de su git-dir) donde instala el guard de reservas (pre-commit): solo
 *       los commits de esa carpeta se comprueban contra las reservas de la historia; el repositorio principal y los
 *       demás worktrees no se tocan. Los hooks que ya tuviera el repositorio (también husky y similares, que
 *       resuelven rutas a partir de su propia ubicación) se enlazan con un envoltorio que los ejecuta en su sitio.
 *       La rama queda marcada con la historia (branch.<rama>.agileforgeTask): otra historia cuyo ID solo difiera en
 *       mayúsculas no puede reutilizarla.
 *       La historia debe estar tomada (en_progreso) y, si se conoce el agente (AGILEFORGE_AGENT_ID), por ese agente.
 *       --base queda guardada en git_meta.base y es la rama destino del PR.
 *       Si el enlace con el tablero falla, deshace el worktree y la rama recién creada.
 *   npm run worktree -- pr US-12 [--remote origin]
 *       Sube la rama al remoto (--remote, o el de branch.<base>.remote, o origin) y abre un PR en BORRADOR con gh; lo enlaza a la historia (pr_url, pr_draft: true). Si la rama
 *       ya tiene un PR abierto en GitHub, lo reutiliza. Solo con la historia en en_progreso o revision y tomada por ti.
 *   npm run worktree -- ready US-12
 *       Si QA aprobó ese mismo PR (git_meta.pr_ready y pr_ready_url == pr_url), lo saca de borrador. Idempotente.
 *   npm run worktree -- status US-12
 *       Muestra rama, worktree, PR y si QA ya lo dio por listo (sin tocar nada).
 *   npm run worktree -- remove US-12 [--force]
 *       Quita el worktree (solo si de verdad es el de la rama story/<id>) y borra worktree_path (la rama se conserva).
 *
 * Requiere git; pr y ready requieren además GitHub CLI (gh) autenticado. AGILEFORGE_GH cambia el binario de gh
 * (un .mjs/.js se ejecuta con node; lo usan las pruebas).
 * Códigos de salida: 0 bien, 1 error, 2 la historia no está en el estado necesario (no tomada, QA pendiente).
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConnection, call } from './lib/af-api.mjs';

const COMMANDS = ['create', 'pr', 'ready', 'status', 'remove'];
const PR_URL = /https?:\/\/\S+\/pull\/\d+/;
/** Hooks de cliente que git ejecuta: solo esos se enlazan (no ayudantes como .husky/_/h ni los .sample). */
const GIT_HOOKS = ['applypatch-msg', 'pre-applypatch', 'post-applypatch', 'pre-commit', 'pre-merge-commit', 'prepare-commit-msg',
  'commit-msg', 'post-commit', 'pre-rebase', 'post-checkout', 'post-merge', 'pre-push', 'pre-auto-gc', 'post-rewrite',
  'reference-transaction', 'push-to-checkout', 'post-index-change', 'fsmonitor-watchman', 'sendemail-validate'];
const USAGE = `Uso: npm run worktree -- <${COMMANDS.join('|')}> <ID-historia> [opciones]

  create US-12 [--base main] [--dir ../wt-US-12] [--no-hook]
  pr     US-12 [--remote origin]   (de nuevo: sube commits nuevos y actualiza el commit enlazado)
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
  const out = { cmd: null, id: null, base: null, dir: null, remote: null, force: false, hook: true, help: false };
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') out.help = true;
    else if (a === '--force') out.force = true;
    else if (a === '--no-hook') out.hook = false;
    else if (a === '--base' || a === '--dir' || a === '--remote') {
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

function run(bin, args, { allowFail = false, cwd, input } = {}) {
  let cmd = bin;
  let argv = args;
  if (bin === 'gh' && process.env.AGILEFORGE_GH) {
    const gh = process.env.AGILEFORGE_GH;
    [cmd, argv] = /\.(m?js)$/.test(gh) ? [process.execPath, [gh, ...args]] : [gh, args];
  }
  const r = spawnSync(cmd, argv, { encoding: 'utf8', cwd, input });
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

/** Compara rutas de worktree tal como las da git (C:/x/y) y Node (C:\\x\\y); sin mayúsculas en Windows. */
export function samePath(a, b) {
  const n = (p) => {
    const r = path.resolve(String(p));
    return process.platform === 'win32' ? r.toLowerCase() : r;
  };
  return n(a) === n(b);
}

/** Lee `git worktree list --porcelain` y devuelve [{path, branch}]. */
export function parseWorktrees(porcelain) {
  const list = [];
  let cur = null;
  for (const line of String(porcelain).split('\n')) {
    if (line.startsWith('worktree ')) {
      cur = { path: line.slice(9).trim(), branch: null };
      list.push(cur);
    } else if (cur && line.startsWith('branch ')) cur.branch = line.slice(7).trim();
  }
  return list;
}

/** Rama destino del PR a partir de la base guardada: origin/main -> main; SHA o HEAD no sirven. */
export function prBase(base) {
  const b = String(base || '').replace(/^refs\/heads\//, '').replace(/^(?:refs\/remotes\/)?origin\//, '');
  if (!b || b === 'HEAD' || /^[0-9a-f]{7,40}$/i.test(b)) return null;
  return b;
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
  if (!run('git', ['check-ref-format', '--branch', branch], { allowFail: true }).ok) fail(`La rama ${branch} no es un nombre válido para git.`);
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

  /** La historia debe estar en uno de esos estados y, si se conoce el agente, tomada por él. */
  function requireOwn(task, states, what) {
    if (!states.includes(task.status)) {
      fail(`${id} está en '${task.status}': ${what} necesita ${states.join(' o ')} (tómala antes con claim_task).`, 2);
    }
    const owner = task.locked_agent || null;
    if (conn.agentId && owner && owner !== conn.agentId) {
      fail(`${id} la tiene tomada otro agente: no puedes hacer ${what} con tu identidad (${conn.agentId}).`, 2);
    }
    if (!conn.agentId) console.warn('! Sin AGILEFORGE_AGENT_ID: no se comprueba que la historia sea tuya.');
  }

  /** Hooks propios del worktree: core.hooksPath por worktree apuntando a <git-dir del worktree>/hooks. */
  function worktreeHooks(dir) {
    const gitDir = run('git', ['rev-parse', '--absolute-git-dir'], { cwd: dir, allowFail: true });
    const common = run('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: dir, allowFail: true });
    if (!gitDir.ok) return { ok: false, why: gitDir.err };
    const hooksDir = path.join(gitDir.out, 'hooks');
    fs.mkdirSync(hooksDir, { recursive: true });
    // Hooks ya existentes del repositorio: un envoltorio los ejecuta en su carpeta original. Copiarlos rompería
    // los que localizan sus ayudantes a partir de su propia ruta ($0), como husky (.husky/_/h).
    const shared = run('git', ['config', '--get', 'core.hooksPath'], { cwd: top, allowFail: true });
    const src = shared.ok && shared.out ? path.resolve(top, shared.out) : common.ok ? path.join(common.out, 'hooks') : null;
    const wrapped = [];
    if (src && fs.existsSync(src) && !samePath(src, hooksDir)) {
      for (const f of fs.readdirSync(src)) {
        const from = path.join(src, f);
        if (!GIT_HOOKS.includes(f) || !fs.statSync(from).isFile()) continue;
        const target = from.replace(/\\/g, '/').replace(/["$`\\]/g, '\\$&');
        fs.writeFileSync(path.join(hooksDir, f), `#!/bin/sh\n# agileforge: hook del repositorio\nexec "${target}" "$@"\n`, { mode: 0o755 });
        wrapped.push(f);
      }
    }
    const set = run('git', ['config', '--worktree', 'core.hooksPath', hooksDir.replace(/\\/g, '/')], { cwd: dir, allowFail: true });
    return set.ok ? { ok: true, hooksDir, wrapped } : { ok: false, why: set.err };
  }

  async function create() {
    const task = await getTask();
    requireOwn(task, ['en_progreso'], 'crear su worktree');

    const dir = path.resolve(top, o.dir || path.join('..', `wt-${id}`));
    if (fs.existsSync(dir)) fail(`Ya existe ${dir}. Usa --dir para otra carpeta o: npm run worktree -- remove ${id}`);
    const base = o.base || run('git', ['rev-parse', '--abbrev-ref', 'HEAD']).out;
    if (o.base && !run('git', ['rev-parse', '--verify', '--quiet', `${o.base}^{commit}`], { allowFail: true }).ok) {
      fail(`--base ${o.base} no existe en este repositorio.`);
    }
    const exists = run('git', ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`], { allowFail: true }).ok;
    // story/<id en minúsculas>: US-12 y us-12 comparten rama. La marca de la rama dice de qué historia es.
    const owner = exists ? run('git', ['config', '--get', `branch.${branch}.agileforgeTask`], { allowFail: true }).out : '';
    if (owner && owner !== id) fail(`La rama ${branch} es de la historia ${owner}, no de ${id}: no se reutiliza.`);
    if (exists) run('git', ['worktree', 'add', dir, branch]);
    else run('git', ['worktree', 'add', '-b', branch, dir, base]);

    const rollback = (why) => {
      run('git', ['worktree', 'remove', '--force', dir], { allowFail: true });
      if (!exists) run('git', ['branch', '-D', branch], { allowFail: true });
      fail(`${why}\n  Se deshizo el worktree${exists ? '' : ' y la rama'}: no queda nada a medias.`);
    };

    const meta = { branch, worktree_path: dir };
    const target = prBase(base);
    if (target) meta.base = target;
    const err = await linkGit(meta);
    if (err) rollback(`El tablero no aceptó el enlace (${err}).`);
    run('git', ['config', `branch.${branch}.agileforgeTask`, id], { allowFail: true });

    // Config por worktree: cada carpeta sabe su historia y su proyecto sin pisar a las demás
    const hadWtCfg = run('git', ['config', '--bool', '--get', 'extensions.worktreeConfig'], { allowFail: true }).out === 'true';
    const cfg = hadWtCfg ? { ok: true } : run('git', ['config', 'extensions.worktreeConfig', 'true'], { allowFail: true });
    if (cfg.ok && !hadWtCfg) {
      console.warn('! Se activó extensions.worktreeConfig en la config del repositorio (git >= 2.20): cada worktree tiene su config.worktree.');
      console.warn('  Herramientas con un git más antiguo dejarán de abrir el repositorio. Se desactiva con: git config --unset extensions.worktreeConfig');
      if (run('git', ['config', '--get', 'core.worktree'], { allowFail: true }).out) {
        console.warn('! core.worktree está en la config compartida: muévela a config.worktree del principal (git help worktree).');
      }
    }
    if (!cfg.ok) console.warn(`! No se pudo activar extensions.worktreeConfig (${cfg.err}): la config por worktree no está disponible.`);
    const set = cfg.ok && run('git', ['config', '--worktree', 'agileforge.task', id], { cwd: dir, allowFail: true });
    if (!set || !set.ok) console.warn(`! No se pudo fijar agileforge.task en el worktree; usa AGILEFORGE_TASK_ID=${id}.`);
    if (cfg.ok && task.project_id) run('git', ['config', '--worktree', 'agileforge.project', String(task.project_id)], { cwd: dir, allowFail: true });

    let hook = 'no instalado (--no-hook)';
    if (o.hook && !cfg.ok) hook = 'no instalado: sin config por worktree el hook acabaría en todo el repositorio';
    else if (o.hook) {
      const wh = worktreeHooks(dir);
      if (!wh.ok) hook = `no instalado: no se pudo fijar core.hooksPath del worktree (${wh.why})`;
      else {
        const guard = path.join(path.dirname(fileURLToPath(import.meta.url)), 'guard-leases.mjs');
        const h = spawnSync(process.execPath, [guard, '--install'], { cwd: dir, encoding: 'utf8' });
        const extra = wh.wrapped.length ? `; hooks del repositorio enlazados: ${wh.wrapped.join(', ')}` : '';
        hook = h.status === 0 ? `guard de reservas activo (pre-commit en ${wh.hooksDir}${extra})` : `no se pudo instalar: ${(h.stderr || h.stdout || '').trim()}`;
      }
    }

    console.log(`✓ ${id} — ${task.title}`);
    console.log(`  worktree: ${dir}`);
    console.log(`  rama:     ${branch}${exists ? ' (existente)' : ` (desde ${base})`}`);
    console.log(`  hook:     ${hook}`);
    console.log(`  Siguiente: trabaja en esa carpeta, haz commit y ejecuta npm run worktree -- pr ${id}`);
    return 0;
  }

  /** Remoto al que se sube la rama: --remote, el de la rama base (branch.<base>.remote) u origin. Debe existir. */
  function pushRemote(meta, cwd) {
    const target = prBase(meta.base);
    const fromBase = target ? run('git', ['config', '--get', `branch.${target}.remote`], { cwd, allowFail: true }).out : '';
    const remote = o.remote || (fromBase && fromBase !== '.' ? fromBase : 'origin');
    if (!run('git', ['remote', 'get-url', remote], { cwd, allowFail: true }).ok) {
      fail(`El remoto '${remote}' no existe en este repositorio. Indica otro con --remote <nombre>.`);
    }
    return remote;
  }

  async function pr() {
    const task = await getTask();
    requireOwn(task, ['en_progreso', 'revision'], 'abrir su PR');
    if (!task.locked_agent) fail(`${id} no tiene dueño: tómala con claim_task antes de subir commits a su PR.`, 2);
    const meta = gitMeta(task);
    // La misma marca que en create: story/us-12 puede ser de us-12 y no de US-12
    const mark = run('git', ['config', '--get', `branch.${branch}.agileforgeTask`], { allowFail: true }).out;
    if (mark && mark !== id) fail(`La rama ${branch} es de la historia ${mark}, no de ${id}: no se sube ni se enlaza.`, 2);
    const cwd = meta.worktree_path && fs.existsSync(meta.worktree_path) ? meta.worktree_path : top;
    const remote = pushRemote(meta, cwd);
    run('git', ['push', '-u', remote, branch], { cwd });
    // commit_sha: el commit que QA verá. ready lo compara con la cabeza real del PR.
    const sha = run('git', ['rev-parse', branch], { cwd }).out;
    let prState = '';
    if (meta.pr_url) {
      const v = run('gh', ['pr', 'view', meta.pr_url, '--json', 'state'], { cwd, allowFail: true });
      try {
        prState = v.ok ? String(JSON.parse(v.out).state || '') : '';
      } catch {
        prState = '';
      }
      if (prState === 'CLOSED' || prState === 'MERGED') {
        console.warn(`! El PR enlazado ${meta.pr_url} está ${prState === 'MERGED' ? 'fusionado' : 'cerrado'}: se abre uno nuevo.`);
      }
    }
    if (meta.pr_url && prState !== 'CLOSED' && prState !== 'MERGED') {
      // Ya hay PR: solo se suben los commits nuevos y se actualiza el commit enlazado
      if (sha !== meta.commit_sha) {
        const err = await linkGit({ commit_sha: sha });
        if (err) fail(`Rama subida, pero no se pudo actualizar el commit de ${id}: ${err}.`);
      }
      console.log(`· ${id} ya tiene PR: ${meta.pr_url} (rama subida, commit ${sha.slice(0, 12)})`);
      return 0;
    }
    // Si la rama ya tiene un PR abierto (a mano o en un intento anterior), se enlaza ese en lugar de crear otro.
    // pr list --head busca por rama de cabecera; pr view <rama> podría resolver otra cosa (un número o una URL).
    const existing = run('gh', ['pr', 'list', '--head', branch, '--state', 'open', '--json', 'url,isDraft,state', '--limit', '1'], { cwd, allowFail: true });
    if (existing.ok) {
      let info = null;
      try {
        const list = JSON.parse(existing.out || '[]');
        info = Array.isArray(list) ? list[0] || null : null;
      } catch {
        info = null;
      }
      if (info?.url && info.state !== 'CLOSED' && info.state !== 'MERGED' && PR_URL.test(info.url)) {
        const err = await linkGit({ pr_url: info.url, pr_draft: info.isDraft !== false, commit_sha: sha });
        if (err) fail(`La rama ya tiene PR (${info.url}) pero no se pudo enlazar a ${id}: ${err}.`);
        console.log(`✓ PR existente enlazado a ${id}: ${info.url}${info.isDraft === false ? '' : ' (borrador)'}`);
        return 0;
      }
    }
    const body = [
      `Historia ${id}: ${task.title}`,
      '',
      task.user_story ? `**Historia:** ${task.user_story}` : '',
      task.dod ? `**DoD:**\n${task.dod}` : '',
      '',
      'PR en borrador: AgileForge lo marca listo cuando QA aprueba la historia (npm run worktree -- ready).',
    ].filter((l, i, a) => l !== '' || a[i - 1] !== '').join('\n');
    const args = ['pr', 'create', '--draft', '--head', branch, '--title', `${id}: ${task.title}`.slice(0, 250), '--body-file', '-'];
    const target = prBase(meta.base);
    if (target) args.push('--base', target);
    const out = run('gh', args, { cwd, input: body }).out;
    const url = (out.match(PR_URL) || [])[0];
    if (!url) fail(`gh no devolvió la URL del PR:\n  ${out}`);
    const err = await linkGit({ pr_url: url, pr_draft: true, commit_sha: sha });
    if (err) fail(`PR creado (${url}) pero no se pudo enlazar a ${id}: ${err}. Enlázalo con link_git.`);
    console.log(`✓ PR borrador enlazado a ${id}: ${url}`);
    return 0;
  }

  async function ready() {
    const task = await getTask();
    const meta = gitMeta(task);
    if (!meta.pr_url) fail(`${id} no tiene PR enlazado. Ejecuta antes: npm run worktree -- pr ${id}`);
    if (!meta.pr_ready) fail(`${id} aún no está completada (aprobación de QA y, si aplica, firma humana): el PR sigue en borrador.`, 2);
    if (meta.pr_ready_url !== meta.pr_url) {
      fail(`QA aprobó otro PR (${meta.pr_ready_url || 'ninguno'}), no ${meta.pr_url}: vuelve a pedir revisión.`, 2);
    }
    if (!meta.pr_ready_sha) {
      fail(`QA aprobó ${id} sin commit enlazado: no se sabe qué código revisó. Ejecuta npm run worktree -- pr ${id} y vuelve a pedir revisión.`, 2);
    }
    const view = run('gh', ['pr', 'view', meta.pr_url, '--json', 'isDraft,headRefOid,state'], { allowFail: true });
    let info = null;
    try {
      info = view.ok ? JSON.parse(view.out) : null;
    } catch {
      info = null;
    }
    // Sin datos del PR no se comprueba nada: no se saca de borrador a ciegas
    if (!info || typeof info.headRefOid !== 'string' || !/^[0-9a-f]{7,64}$/i.test(info.headRefOid)) {
      fail(`No se pudo leer el PR ${meta.pr_url} con gh (${view.ok ? 'sin headRefOid' : view.err || 'error'}): no se saca de borrador.`, 2);
    }
    if (info.state && info.state !== 'OPEN') {
      fail(`El PR ${meta.pr_url} está ${info.state === 'MERGED' ? 'fusionado' : 'cerrado'}: no hay nada que sacar de borrador.`, 2);
    }
    const isDraft = info.isDraft !== false;
    // QA aprobó un commit concreto: si el PR recibió commits después, esos no están revisados
    if (info.headRefOid !== meta.pr_ready_sha) {
      fail(`El PR tiene commits que QA no aprobó (aprobado ${meta.pr_ready_sha.slice(0, 12)}, PR en ${info.headRefOid.slice(0, 12)}). `
        + `Ejecuta npm run worktree -- pr ${id} y vuelve a pedir revisión.`, 2);
    }
    if (!isDraft) {
      const err = meta.pr_draft ? await linkGit({ pr_url: meta.pr_url, pr_draft: false }) : null;
      if (err) console.error(`⚠ El PR ya estaba listo en GitHub, pero el tablero no se actualizó: ${err}`);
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
    console.log(`  rama:     ${meta.branch || '—'}${meta.base ? ` (base ${meta.base})` : ''}`);
    console.log(`  worktree: ${meta.worktree_path || '—'}${missing}`);
    console.log(`  PR:       ${meta.pr_url || '—'}${meta.pr_url ? (meta.pr_ready ? ' (completada: listo)' : ' (borrador)') : ''}`);
    return 0;
  }

  async function remove() {
    const task = await getTask();
    const meta = gitMeta(task);
    const dir = meta.worktree_path || path.resolve(top, '..', `wt-${id}`);
    if (fs.existsSync(dir)) {
      // Solo se quita si git confirma que esa carpeta es el worktree de story/<id>: nunca otra carpeta ni el repo principal
      const list = parseWorktrees(run('git', ['worktree', 'list', '--porcelain']).out);
      const wt = list.find((w) => samePath(w.path, dir));
      if (!wt) fail(`${dir} no es un worktree de este repositorio: no se toca.`);
      if (wt.branch !== `refs/heads/${branch}`) fail(`${dir} tiene la rama ${wt.branch || '(desacoplada)'}, no ${branch}: no se quita.`);
      if (samePath(wt.path, list[0].path)) fail('Esa carpeta es el repositorio principal: no se quita.');
      run('git', ['worktree', 'remove', ...(o.force ? ['--force'] : []), dir]);
    } else run('git', ['worktree', 'prune'], { allowFail: true });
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
