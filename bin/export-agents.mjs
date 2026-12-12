#!/usr/bin/env node
/**
 * Exporta el equipo del proyecto activo como archivos del repositorio: AGENTS.md, .agents/skills/<rol>/SKILL.md
 * y la tarjeta de descubrimiento .agents/agileforge-team.json. Los datos salen de GET export/agents.
 *
 * Uso:
 *   npm run export-agents                    escribe en la carpeta del proyecto activo (su ruta en el panel)
 *   npm run export-agents -- --out ../repo   escribe en esa carpeta (debe existir)
 *   npm run export-agents -- --dry-run       solo lista lo que escribiría y podaría
 *   npm run export-agents -- --force         sobrescribe archivos que no generó AgileForge
 *   npm run export-agents -- --help
 *
 * Sin --out el destino es la ruta del proyecto en el panel; si no hay, la carpeta desde la que se lanzó npm
 * (INIT_CWD). Nunca escribe en la instalación de AgileForge sin --out explícito.
 * Solo escribe rutas relativas que quedan dentro de la carpeta destino (también tras resolver enlaces simbólicos),
 * no pisa un AGENTS.md o SKILL.md escrito a mano y poda los SKILL.md generados de roles que ya no existen.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConnection, call } from './lib/af-api.mjs';

/** Marca que el panel pone en AGENTS.md y en cada SKILL.md generado. */
export const MARK = 'Generado por AgileForge';
const AGILEFORGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SKILLS_DIR = path.join('.agents', 'skills');

const USAGE = `Exporta AGENTS.md, Agent Skills y la tarjeta A2A del proyecto activo

  npm run export-agents                    escribe en la carpeta del proyecto activo
  npm run export-agents -- --out <dir>     escribe en esa carpeta
  npm run export-agents -- --dry-run       solo lista lo que escribiría y podaría
  npm run export-agents -- --force         sobrescribe archivos que no generó AgileForge`;

export function parseArgs(argv) {
  const out = { out: null, dryRun: false, force: false, help: false, unknown: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--out') {
      if (!argv[i + 1] || argv[i + 1].startsWith('--')) throw new Error('--out necesita una carpeta');
      out.out = argv[++i];
    } else if (a === '--dry-run') out.dryRun = true;
    else if (a === '--force') out.force = true;
    else if (a === '--help' || a === '-h') out.help = true;
    else out.unknown.push(a);
  }
  return out;
}

/** Resuelve una ruta del export dentro de root; null si es absoluta, sale de root o tiene segmentos raros. */
export function safeTarget(root, rel) {
  if (typeof rel !== 'string' || rel === '' || rel.length > 300 || rel.includes('\0')) return null;
  if (path.isAbsolute(rel) || /^[A-Za-z]:/.test(rel) || rel.split(/[\\/]/).some((s) => s === '..' || s === '')) return null;
  const base = path.resolve(root);
  const full = path.resolve(base, rel);
  return full.startsWith(base + path.sep) ? full : null;
}

const within = (base, p) => p === base || p.startsWith(base + path.sep);

/**
 * true si escribir en target no escapa de root por un enlace simbólico: el directorio existente más cercano,
 * ya resuelto, sigue dentro de root resuelto, y el propio archivo no es un enlace.
 */
function staysInside(rootReal, target) {
  try {
    if (fs.lstatSync(target).isSymbolicLink()) return false;
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
  let dir = path.dirname(target);
  while (!fs.existsSync(dir)) dir = path.dirname(dir);
  return within(rootReal, fs.realpathSync(dir));
}

/** Un archivo existente es "nuestro" si lleva la marca (md) o es la tarjeta del equipo de AgileForge (json). */
function generatedByUs(file) {
  const text = fs.readFileSync(file, 'utf8');
  if (file.endsWith('.json')) {
    try {
      return String(JSON.parse(text)?.name ?? '').startsWith('AgileForge');
    } catch {
      return false; // JSON ilegible: no es la tarjeta que generamos, se protege
    }
  }
  return text.includes(MARK);
}

/**
 * Escribe los archivos y poda los SKILL.md generados que ya no están en el export.
 * opts: { dryRun, force } (un booleano se toma como dryRun, por compatibilidad).
 * Devuelve { written, rejected, kept, pruned }: kept son archivos ajenos que no se pisaron.
 */
export function writeFiles(root, files, opts = {}) {
  const { dryRun = false, force = false } = typeof opts === 'boolean' ? { dryRun: opts } : opts;
  const rootReal = fs.realpathSync(path.resolve(root));
  const written = [];
  const rejected = [];
  const kept = [];
  for (const f of Array.isArray(files) ? files : []) {
    const target = safeTarget(root, f?.path);
    if (!target || typeof f.content !== 'string' || !staysInside(rootReal, target)) {
      rejected.push(String(f?.path));
      continue;
    }
    if (!force && fs.existsSync(target) && !generatedByUs(target)) {
      kept.push(f.path);
      continue;
    }
    if (!dryRun) {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      if (!staysInside(rootReal, target)) { // un enlace creado entre la comprobación y el mkdir
        rejected.push(f.path);
        continue;
      }
      fs.writeFileSync(target, f.content, 'utf8');
    }
    written.push(f.path);
  }
  const pruned = pruneSkills(rootReal, files, dryRun);
  return { written, rejected, kept, pruned };
}

/** Borra .agents/skills/<x>/SKILL.md con la marca cuyo rol ya no se exporta (y su carpeta si queda vacía). */
function pruneSkills(rootReal, files, dryRun) {
  const dir = path.join(rootReal, SKILLS_DIR);
  if (!fs.existsSync(dir) || fs.lstatSync(dir).isSymbolicLink()) return [];
  const exported = new Set((Array.isArray(files) ? files : []).map((f) => String(f?.path).replace(/\\/g, '/')));
  const pruned = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!ent.isDirectory()) continue;
    const rel = `.agents/skills/${ent.name}/SKILL.md`;
    const file = path.join(dir, ent.name, 'SKILL.md');
    if (exported.has(rel) || !fs.existsSync(file) || fs.lstatSync(file).isSymbolicLink() || !generatedByUs(file)) continue;
    if (!dryRun) {
      fs.unlinkSync(file);
      if (fs.readdirSync(path.join(dir, ent.name)).length === 0) fs.rmdirSync(path.join(dir, ent.name));
    }
    pruned.push(rel);
  }
  return pruned;
}

/** Destino: --out; si no, la ruta del proyecto en el panel; si no, la carpeta desde la que se lanzó npm. */
export function resolveRoot(args, projectPath, env = process.env, cwd = process.cwd()) {
  if (args.out) return { root: path.resolve(cwd, args.out), source: '--out' };
  if (typeof projectPath === 'string' && projectPath.trim() !== '' && fs.existsSync(projectPath) && fs.statSync(projectPath).isDirectory()) {
    return { root: path.resolve(projectPath), source: 'proyecto' };
  }
  return { root: path.resolve(env.INIT_CWD || cwd), source: env.INIT_CWD ? 'INIT_CWD' : 'cwd' };
}

/** deps permite probar main() sin panel: { loadConnection, call, env, cwd, log, err }. */
export async function main(argv = process.argv.slice(2), deps = {}) {
  const d = { loadConnection, call, env: process.env, cwd: process.cwd(), log: console.log, err: console.error, ...deps };
  let args;
  try {
    args = parseArgs(argv);
  } catch (e) {
    d.err(e.message);
    return 2;
  }
  if (args.help) {
    d.log(USAGE);
    return 0;
  }
  if (args.unknown.length) {
    d.err(`Opción desconocida: ${args.unknown.join(' ')}\n\n${USAGE}`);
    return 2;
  }
  if (args.out) {
    const r = path.resolve(d.cwd, args.out);
    if (!fs.existsSync(r) || !fs.statSync(r).isDirectory()) {
      d.err(`La carpeta destino no existe: ${r}`);
      return 2;
    }
  }
  const res = await d.call(d.loadConnection(), 'GET', 'export/agents');
  if (res.error || !res.json?.files) {
    d.err(`No se pudo exportar: ${res.error || 'respuesta sin archivos'}`);
    return 1;
  }
  const { root, source } = resolveRoot(args, res.json.project_path, d.env, d.cwd);
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
    d.err(`La carpeta destino no existe: ${root}`);
    return 2;
  }
  if (source !== '--out' && fs.realpathSync(root) === fs.realpathSync(AGILEFORGE_ROOT)) {
    d.err(`El destino (${root}) es la instalación de AgileForge, no tu proyecto. Indica la carpeta con --out <dir> o fija la ruta del proyecto en el panel.`);
    return 2;
  }
  const { written, rejected, kept, pruned } = writeFiles(root, res.json.files, { dryRun: args.dryRun, force: args.force });
  const sim = args.dryRun ? '(simulado) ' : '';
  for (const p of written) d.log(`${sim}${p}`);
  for (const p of pruned) d.log(`${sim}podado ${p} (rol que ya no está en el equipo)`);
  for (const s of res.json.skipped ?? []) {
    d.err(`Rol omitido: ${s.id} (${s.reason}${s.collides_with ? `, choca con ${s.collides_with}` : ''})`);
  }
  if (kept.length) {
    d.err(`No se sobrescribieron por no llevar la marca «${MARK}» (usa --force si quieres reemplazarlos): ${kept.join(', ')}`);
  }
  if (rejected.length) {
    d.err(`Rutas rechazadas por salir de la carpeta destino: ${rejected.join(', ')}`);
    return 1;
  }
  d.log(`${written.length} archivos ${args.dryRun ? 'por escribir' : 'escritos'} en ${root} (destino: ${source})`);
  return kept.length ? 3 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then((code) => process.exit(code), (e) => {
    console.error(`export-agents: ${e.message}`);
    process.exit(1);
  });
}
