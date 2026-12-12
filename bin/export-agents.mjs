#!/usr/bin/env node
/**
 * Exporta el equipo del proyecto activo como archivos del repositorio: AGENTS.md, .agents/skills/<rol>/SKILL.md
 * y la tarjeta de descubrimiento .agents/agileforge-team.json. Los datos salen de GET export/agents.
 *
 * Uso:
 *   npm run export-agents                    escribe en la carpeta actual
 *   npm run export-agents -- --out ../repo   escribe en esa carpeta (debe existir)
 *   npm run export-agents -- --dry-run       solo lista lo que escribiría
 *   npm run export-agents -- --help
 *
 * Solo escribe rutas relativas que quedan dentro de la carpeta destino; cualquier otra se rechaza.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConnection, call } from './lib/af-api.mjs';

const USAGE = `Exporta AGENTS.md, Agent Skills y la tarjeta A2A del proyecto activo

  npm run export-agents                    escribe en la carpeta actual
  npm run export-agents -- --out <dir>     escribe en esa carpeta
  npm run export-agents -- --dry-run       solo lista lo que escribiría`;

export function parseArgs(argv) {
  const out = { out: null, dryRun: false, help: false, unknown: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--out') {
      if (!argv[i + 1] || argv[i + 1].startsWith('--')) throw new Error('--out necesita una carpeta');
      out.out = argv[++i];
    } else if (a === '--dry-run') out.dryRun = true;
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

/** Escribe los archivos; devuelve { written, rejected }. */
export function writeFiles(root, files, dryRun = false) {
  const written = [];
  const rejected = [];
  for (const f of Array.isArray(files) ? files : []) {
    const target = safeTarget(root, f?.path);
    if (!target || typeof f.content !== 'string') {
      rejected.push(String(f?.path));
      continue;
    }
    if (!dryRun) {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, f.content, 'utf8');
    }
    written.push(f.path);
  }
  return { written, rejected };
}

async function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(e.message);
    return 2;
  }
  if (args.help) {
    console.log(USAGE);
    return 0;
  }
  if (args.unknown.length) {
    console.error(`Opción desconocida: ${args.unknown.join(' ')}\n\n${USAGE}`);
    return 2;
  }
  const root = path.resolve(args.out ?? process.cwd());
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
    console.error(`La carpeta destino no existe: ${root}`);
    return 2;
  }
  const conn = loadConnection();
  const res = await call(conn, 'GET', 'export/agents');
  if (res.error || !res.json?.files) {
    console.error(`No se pudo exportar: ${res.error || 'respuesta sin archivos'}`);
    return 1;
  }
  const { written, rejected } = writeFiles(root, res.json.files, args.dryRun);
  for (const p of written) console.log(`${args.dryRun ? '(simulado) ' : ''}${p}`);
  for (const s of res.json.skipped ?? []) {
    console.warn(`Rol omitido: ${s.id} (${s.reason}${s.collides_with ? `, choca con ${s.collides_with}` : ''})`);
  }
  if (rejected.length) {
    console.error(`Rutas rechazadas por salir de la carpeta destino: ${rejected.join(', ')}`);
    return 1;
  }
  console.log(`${written.length} archivos ${args.dryRun ? 'por escribir' : 'escritos'} en ${root}`);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then((code) => process.exit(code), (e) => {
    console.error(`export-agents: ${e.message}`);
    process.exit(1);
  });
}
