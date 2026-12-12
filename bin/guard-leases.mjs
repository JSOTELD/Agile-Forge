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
 *   npm run guard -- --task US-12     trata como propias las reservas de esa historia
 *   npm run guard -- --files a.php b.php   comprueba esos archivos en lugar de los preparados
 *
 * Variables: AGILEFORGE_AGENT_ID / AGILEFORGE_AGENT_KEY (identidad del agente), AGILEFORGE_TASK_ID,
 * AGILEFORGE_GUARD_STRICT=1 (bloquea también si el panel no responde; por defecto solo avisa).
 * Saltarlo en un caso puntual: git commit --no-verify (queda en manos de quien lo hace).
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConnection, call } from './lib/af-api.mjs';

const MARK = '# agileforge-guard-leases';
const args = process.argv.slice(2);
const has = (f) => args.includes(f);
const argVal = (f) => {
  const i = args.indexOf(f);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : null;
};

function git(...a) {
  const r = spawnSync('git', a, { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${a.join(' ')}: ${(r.stderr || '').trim()}`);
  return r.stdout.trim();
}

function hookPath() {
  const gitDir = git('rev-parse', '--git-path', 'hooks');
  return path.resolve(gitDir, 'pre-commit');
}

function install() {
  const file = hookPath();
  const script = fileURLToPath(import.meta.url).replace(/\\/g, '/');
  const body = `#!/bin/sh\n${MARK}\nnode "${script}" || exit 1\n`;
  if (fs.existsSync(file)) {
    const cur = fs.readFileSync(file, 'utf8');
    if (cur.includes(MARK)) {
      console.log(`✓ El hook ya estaba instalado: ${file}`);
      return 0;
    }
    // Hook ajeno: se encadena sin borrarlo
    fs.writeFileSync(file, `${cur.replace(/\s*$/, '\n')}${MARK}\nnode "${script}" || exit 1\n`);
    console.log(`✓ Guard añadido al final del hook existente: ${file}`);
    return 0;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body, { mode: 0o755 });
  console.log(`✓ Hook pre-commit instalado: ${file}`);
  return 0;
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
  lines.splice(i, 2);
  const rest = lines.join('\n').trim();
  if (rest === '' || rest === '#!/bin/sh') fs.unlinkSync(file);
  else fs.writeFileSync(file, `${rest}\n`);
  console.log(`✓ Guard retirado de ${file}`);
  return 0;
}

async function check() {
  const explicit = has('--files') ? args.slice(args.indexOf('--files') + 1).filter((a) => !a.startsWith('--')) : null;
  let files = explicit;
  if (!files) {
    // Rutas relativas a la raíz del repositorio, igual que las reserva reserve_files
    files = git('diff', '--cached', '--name-only', '--diff-filter=ACMRD')
      .split('\n')
      .map((f) => f.trim())
      .filter(Boolean);
  }
  if (files.length === 0) return 0;
  files = files.slice(0, 500);

  const strict = process.env.AGILEFORGE_GUARD_STRICT === '1';
  let conn;
  try {
    conn = loadConnection();
  } catch (e) {
    console.error(`⚠ Guard de reservas: ${e.message}`);
    return strict ? 1 : 0;
  }
  const taskId = argVal('--task') || process.env.AGILEFORGE_TASK_ID || null;
  const body = { client: 'git-hook', files };
  if (taskId) body.task_id = taskId;
  const r = await call(conn, 'POST', 'leases/check', body);
  if (r.status !== 200 || !r.json) {
    console.error(`⚠ Guard de reservas: no se pudo comprobar (${r.error}).${strict ? ' Commit detenido (AGILEFORGE_GUARD_STRICT=1).' : ' Se continúa.'}`);
    return strict ? 1 : 0;
  }
  if (r.json.released_stale > 0) {
    console.log(`· Se liberaron ${r.json.released_stale} reservas caducadas.`);
  }
  if (r.json.ok) return 0;

  console.error('✗ Commit detenido: estos archivos están reservados por otro agente.\n');
  for (const c of r.json.conflicts) {
    const who = [c.role_key, c.agent_id].filter(Boolean).join(' / ');
    console.error(`  ${c.file}  →  ${c.task_id} (${who})${c.expires_at ? `, caduca ${c.expires_at}` : ''}`);
  }
  console.error('\n  Opciones: coordina con ese agente (ask_agent), espera a que libere (release_files),');
  console.error('  quita el archivo del commit (git restore --staged <archivo>) o usa --task <id> si la reserva es tuya.');
  return 1;
}

let code;
try {
  if (has('--install')) code = install();
  else if (has('--uninstall')) code = uninstall();
  else code = await check();
} catch (e) {
  console.error(`✗ Guard de reservas: ${e.message}`);
  code = 1;
}
process.exit(code);
