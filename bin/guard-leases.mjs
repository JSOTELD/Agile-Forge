#!/usr/bin/env node
/**
 * Guard de reservas de archivos (pre-commit).
 *
 * Antes de cada commit envía los archivos preparados (git diff --cached) a POST leases/check. Si otro agente
 * tiene reservado alguno, el commit se detiene y se indica la historia, el rol y cuándo caduca la reserva.
 * El servidor libera de paso las reservas caducadas, así que un agente caído no bloquea a nadie para siempre.
 *
 * Uso:
 *   npm run guard                     comprueba lo preparado ahora
 *   npm run guard -- --install        instala el hook .git/hooks/pre-commit del repositorio actual
 *   npm run guard -- --uninstall      quita el hook (solo si lo instaló este script)
 *   npm run guard -- --task US-12     trata como propias las reservas de esa historia (solo si la tiene tomada tu agente)
 *   npm run guard -- --files a.php b.php   comprueba esos archivos en lugar de los preparados
 *   npm run guard -- --help           muestra esta ayuda
 *
 * La historia propia se toma, por orden, de --task, AGILEFORGE_TASK_ID o `git config agileforge.task`
 * (npm run worktree -- create la fija en cada worktree). El servidor solo la acepta si está tomada por
 * el agente que llama (AGILEFORGE_AGENT_ID + AGILEFORGE_AGENT_KEY): pasar la historia de otro no salta el guard.
 *
 * Variables: AGILEFORGE_AGENT_ID / AGILEFORGE_AGENT_KEY (identidad del agente), AGILEFORGE_TASK_ID,
 * AGILEFORGE_GUARD_STRICT=1 (bloquea también si el panel no responde; por defecto solo avisa).
 * Saltarlo en un caso puntual: git commit --no-verify (queda en manos de quien lo hace).
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadConnection, call } from './lib/af-api.mjs';

export const MARK = '# agileforge-guard-leases';
const BATCH = 500; // máximo que acepta POST leases/check por petición

/** Interpreta argv: banderas, --task <id> y --files <ruta...> (hasta la siguiente bandera). */
export function parseArgs(argv) {
  const out = { flags: new Set(), task: null, files: null, unknown: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--task') {
      if (!argv[i + 1] || argv[i + 1].startsWith('--')) throw new Error('--task necesita un ID de historia');
      out.task = argv[++i];
    } else if (a === '--files') {
      out.files = [];
      while (argv[i + 1] !== undefined && !argv[i + 1].startsWith('--')) out.files.push(argv[++i]);
    } else if (['--install', '--uninstall', '--help', '-h'].includes(a)) {
      out.flags.add(a === '-h' ? '--help' : a);
    } else {
      out.unknown.push(a);
    }
  }
  return out;
}

const USAGE = `Guard de reservas de archivos (pre-commit)

  npm run guard                          comprueba los archivos preparados (git diff --cached)
  npm run guard -- --install             instala el hook pre-commit en este repositorio
  npm run guard -- --uninstall           quita el hook (solo la parte del guard)
  npm run guard -- --task US-12          tu historia (también AGILEFORGE_TASK_ID o git config agileforge.task)
  npm run guard -- --files a.php b/      comprueba esas rutas en lugar de las preparadas

Variables: AGILEFORGE_AGENT_ID, AGILEFORGE_AGENT_KEY, AGILEFORGE_GUARD_STRICT=1 (bloquea si el panel no responde).
Saltarlo una vez: git commit --no-verify.`;

function git(...a) {
  const r = spawnSync('git', a, { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${a.join(' ')}: ${(r.stderr || '').trim()}`);
  return r.stdout.trim();
}

function hookPath() {
  const gitDir = git('rev-parse', '--git-path', 'hooks');
  return path.resolve(gitDir, 'pre-commit');
}

/**
 * Orden que ejecuta el hook. Si el script vive dentro del repositorio, la ruta es relativa a su raíz: el hook sigue
 * funcionando si el repositorio se mueve o se clona en otra carpeta, y en cada worktree usa su propia copia.
 */
export function hookCommand(scriptPath, topLevel) {
  const script = path.resolve(scriptPath);
  if (topLevel) {
    const rel = path.relative(path.resolve(topLevel), script);
    if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) {
      return `node "$(git rev-parse --show-toplevel)/${rel.replace(/\\/g, '/')}" || exit 1`;
    }
  }
  return `node "${script.replace(/\\/g, '/')}" || exit 1`;
}

function install() {
  const file = hookPath();
  const cmd = hookCommand(fileURLToPath(import.meta.url), git('rev-parse', '--show-toplevel'));
  const body = `#!/bin/sh\n${MARK}\n${cmd}\n`;
  // El proyecto queda fijado en el repositorio: el hook no depende de qué proyecto esté activo en el panel
  const envProject = (process.env.AGILEFORGE_PROJECT || '').trim();
  if (envProject) {
    git('config', 'agileforge.project', envProject);
    console.log(`· Proyecto fijado en git config agileforge.project = ${envProject}`);
  }
  if (fs.existsSync(file)) {
    const cur = fs.readFileSync(file, 'utf8');
    if (cur.includes(MARK)) {
      console.log(`✓ El hook ya estaba instalado: ${file}`);
      return 0;
    }
    // Hook ajeno: el guard va justo tras el shebang. Al final no se ejecutaría si el hook termina con exit 0.
    const lines = cur.split('\n');
    const at = lines[0].startsWith('#!') ? 1 : 0;
    lines.splice(at, 0, MARK, cmd);
    fs.writeFileSync(file, lines.join('\n'));
    console.log(`✓ Guard añadido al principio del hook existente: ${file}`);
    strictNote();
    return 0;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body, { mode: 0o755 });
  console.log(`✓ Hook pre-commit instalado: ${file}`);
  strictNote();
  return 0;
}

function strictNote() {
  if (process.env.AGILEFORGE_GUARD_STRICT !== '1') {
    console.log('· Si el panel no responde, el guard avisa y deja pasar el commit. Para bloquearlo: AGILEFORGE_GUARD_STRICT=1.');
  }
}

function uninstall() {
  const file = hookPath();
  if (!fs.existsSync(file)) {
    console.log('· No hay hook pre-commit.');
    return 0;
  }
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  const i = lines.indexOf(MARK);
  if (i < 0) {
    console.log('· El hook pre-commit no es del guard; no se toca.');
    return 0;
  }
  lines.splice(i, 2); // la marca y la línea "node ... || exit 1" que la sigue
  const rest = lines.join('\n').trim();
  if (rest === '' || rest === '#!/bin/sh') fs.unlinkSync(file);
  else fs.writeFileSync(file, `${rest}\n`);
  console.log(`✓ Guard retirado de ${file}`);
  return 0;
}

/** Proyecto del worktree: AGILEFORGE_PROJECT o `git config agileforge.project` (lo fija npm run worktree -- create). */
function ownProject() {
  if (process.env.AGILEFORGE_PROJECT) return process.env.AGILEFORGE_PROJECT.trim() || null;
  const r = spawnSync('git', ['config', '--get', 'agileforge.project'], { encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() || null : null;
}

/**
 * Archivos preparados, relativos a la raíz. -z evita que git entrecomille rutas con espacios o tildes.
 * Un renombrado cuenta por las dos rutas: borrar el original también toca un archivo que puede estar reservado.
 */
export function parseNameStatus(out) {
  const parts = out.split('\0').filter((p) => p !== '');
  const files = [];
  for (let i = 0; i < parts.length; i++) {
    const st = parts[i];
    if (/^[RC]/.test(st)) {
      files.push(parts[i + 1], parts[i + 2]);
      i += 2;
    } else {
      files.push(parts[i + 1]);
      i += 1;
    }
  }
  return [...new Set(files.filter(Boolean))];
}

function stagedFiles() {
  const r = spawnSync('git', ['diff', '--cached', '--name-status', '-M', '-z', '--diff-filter=ACMRD'], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git diff --cached: ${(r.stderr || '').trim()}`);
  return parseNameStatus(r.stdout);
}

function ownTask(opts) {
  if (opts.task) return opts.task;
  if (process.env.AGILEFORGE_TASK_ID) return process.env.AGILEFORGE_TASK_ID.trim() || null;
  const r = spawnSync('git', ['config', '--get', 'agileforge.task'], { encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() || null : null;
}

/**
 * Comprueba los archivos contra las reservas. deps permite inyectar conexión, llamada y entorno (pruebas):
 * { loadConnection, call, env, stagedFiles, ownTask, ownProject }.
 */
export async function check(opts, deps = {}) {
  const env = deps.env || process.env;
  const d = { loadConnection, call, stagedFiles, ownTask, ownProject, ...deps };
  let files = opts.files;
  if (!files) {
    // Rutas relativas a la raíz del repositorio, igual que las reserva reserve_files
    files = d.stagedFiles();
  }
  if (files.length === 0) return 0;

  const strict = env.AGILEFORGE_GUARD_STRICT === '1';
  let conn;
  try {
    conn = d.loadConnection();
  } catch (e) {
    console.error(`⚠ Guard de reservas: ${e.message}${strict ? ' Commit detenido (AGILEFORGE_GUARD_STRICT=1).' : ' Se continúa.'}`);
    return strict ? 1 : 0;
  }
  if (conn.agentId && !conn.agentKey) {
    // Sin clave el panel rechaza el agent_id (401): se avisa con la causa exacta en lugar de un error genérico
    console.error(`⚠ Guard de reservas: AGILEFORGE_AGENT_ID=${conn.agentId} pero falta AGILEFORGE_AGENT_KEY. Defínela con la clave de ese agente (la misma que usa su MCP).`);
  } else if (!conn.agentId) {
    console.error('⚠ Guard de reservas: falta la identidad del agente (AGILEFORGE_AGENT_ID / AGILEFORGE_AGENT_KEY). Tus propias reservas contarán como ajenas.');
  }
  const taskId = d.ownTask(opts);
  const project = d.ownProject();
  const conflicts = [];
  let released = 0;
  let taskVerified = null;
  // En lotes: un commit grande (merge, renombrado masivo) se comprueba entero, no solo los 500 primeros
  for (let i = 0; i < files.length; i += BATCH) {
    const body = { client: 'git-hook', files: files.slice(i, i + BATCH) };
    if (taskId) body.task_id = taskId;
    if (project) body.project = project;
    const r = await d.call(conn, 'POST', 'leases/check', body);
    if (r.status !== 200 || !r.json) {
      console.error(`⚠ Guard de reservas: no se pudo comprobar (${r.error}).${strict ? ' Commit detenido (AGILEFORGE_GUARD_STRICT=1).' : ' Se continúa.'}`);
      return strict ? 1 : 0;
    }
    released += Number(r.json.released_stale || 0);
    if (r.json.task_verified !== undefined && r.json.task_verified !== null) taskVerified = r.json.task_verified;
    conflicts.push(...(r.json.conflicts || []));
  }
  if (released > 0) {
    console.log(`· Se liberaron ${released} reservas caducadas.`);
  }
  if (taskId && taskVerified === false) {
    console.log(`· La historia ${taskId} no está tomada por tu agente (AGILEFORGE_AGENT_ID): sus reservas no cuentan como tuyas.`);
  }
  if (conflicts.length === 0) return 0;

  console.error('✗ Commit detenido: estos archivos están reservados por otro agente.\n');
  for (const c of conflicts) {
    const who = [c.role_key, c.agent_id].filter(Boolean).join(' / ');
    console.error(`  ${c.file}  →  ${c.task_id} (${who})${c.expires_at ? `, caduca ${c.expires_at}` : ''}`);
  }
  console.error('\n  Opciones: coordina con ese agente (ask_agent), espera a que libere (release_files),');
  console.error('  quita el archivo del commit (git restore --staged <archivo>) o usa --task <id> si la reserva es tuya.');
  return 1;
}

/** Punto de entrada: devuelve el código de salida (0 pasa, 1 detiene el commit, 2 uso incorrecto). */
export async function main(argv) {
  try {
    const opts = parseArgs(argv);
    if (opts.flags.has('--help')) {
      console.log(USAGE);
      return 0;
    }
    if (opts.unknown.length) {
      console.error(`✗ Opción desconocida: ${opts.unknown.join(' ')}\n\n${USAGE}`);
      return 2;
    }
    if (opts.flags.has('--install')) return install();
    if (opts.flags.has('--uninstall')) return uninstall();
    return await check(opts);
  } catch (e) {
    console.error(`✗ Guard de reservas: ${e.message}`);
    return 1;
  }
}

// Solo al ejecutarse como script: importarlo (pruebas) no termina el proceso
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  process.exit(await main(process.argv.slice(2)));
}
