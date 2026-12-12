#!/usr/bin/env node
// AgileForge: control de entrega de una página hecha con taste-skill (no es parte del upstream).
// Comprueba las reglas que la prueba A/B mostró que el upstream no garantiza:
//   AF-ASSETS   solo se entregan los assets que la página usa (copiar <skill>/assets entero deja ~39 MB)
//   AF-ASSUMED  ningún dato de negocio inventado se muestra como real (precio, horario, teléfono...)
//   AF-GATE     el gate de taste-skill corrió y no quedan FAIL abiertos sin waiver
//   AF-STAND-IN las fotos de stand-in de la librería se declaran en credits.html (aviso)
//
// Uso:  node af-check.mjs <carpeta-del-proyecto> [--page index.html] [--max-mb 8] [--prune]
//                         [--allow-assumed] [--json]
// Salida: una línea por hallazgo y al final `AF-CHECK: PASS` (exit 0) o `AF-CHECK: FAIL n` (exit 1).
// Uso incorrecto: exit 2. --prune borra de assets/ los archivos no referenciados (son copias del kit).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TEXT_EXT = new Set(['.html', '.htm', '.css', '.js', '.mjs', '.svg', '.json', '.webmanifest']);
const IMG_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.avif', '.gif']);
const SKIP_DIRS = new Set(['.taste-skill', '.git', 'node_modules', 'shots']);
const PLACEHOLDER = /por confirmar|pendiente|a confirmar|consultar|\[[^\]]+\]|\bTBD\b|\bTBC\b|to be confirmed/i;
const UNREF_FAIL_BYTES = 512 * 1024;

export function parseArgs(argv) {
  const o = { dir: null, page: 'index.html', maxMb: 8, prune: false, allowAssumed: false, json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--page') o.page = argv[++i];
    else if (a === '--max-mb') o.maxMb = Number(argv[++i]);
    else if (a === '--prune') o.prune = true;
    else if (a === '--allow-assumed') o.allowAssumed = true;
    else if (a === '--json') o.json = true;
    else if (a.startsWith('--')) throw new Error(`opción desconocida: ${a}`);
    else o.dir = a;
  }
  if (!o.dir) throw new Error('falta la carpeta del proyecto');
  if (!o.page || !Number.isFinite(o.maxMb) || o.maxMb <= 0) throw new Error('--page o --max-mb inválidos');
  return o;
}

function walk(dir, root, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) walk(path.join(dir, e.name), root, out); }
    else if (e.isFile()) out.push(path.relative(root, path.join(dir, e.name)).split(path.sep).join('/'));
  }
  return out;
}

// Rutas candidatas dentro de un archivo de texto: atributos, url(), import, srcset y cadenas con extensión.
function candidates(text) {
  const found = new Set();
  const add = (s) => { const v = s.trim().split(/[?#]/)[0]; if (v && !/^(https?:|data:|mailto:|tel:|\/\/|#)/i.test(v)) found.add(v); };
  for (const m of text.matchAll(/\b(?:src|href|poster|data-src|content)\s*=\s*["']([^"']+)["']/gi)) add(m[1]);
  for (const m of text.matchAll(/\bsrcset\s*=\s*["']([^"']+)["']/gi)) for (const part of m[1].split(',')) add(part.trim().split(/\s+/)[0]);
  for (const m of text.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/gi)) add(m[1]);
  for (const m of text.matchAll(/["'`]([^"'`\s${}]+\.(?:css|js|mjs|json|svg|jpe?g|png|webp|avif|gif|woff2?|mp4|webm|glsl|html))["'`]/gi)) add(m[1]);
  return found;
}

export function referencedFiles(root, page) {
  const all = new Set(walk(root, root));
  const seen = new Set();
  const queue = [page, ...[...all].filter((f) => !f.includes('/') && /\.html?$/i.test(f))];
  const html = fs.existsSync(path.join(root, page)) ? fs.readFileSync(path.join(root, page), 'utf8') : '';
  // las piezas que system.js carga por id (data-moment="x" carga assets/moments/x/)
  for (const m of html.matchAll(/data-moment\s*=\s*["']([^"']+)["']/gi)) for (const id of m[1].split(/\s+/)) {
    for (const f of all) if (f.startsWith(`assets/moments/${id}/`)) queue.push(f);
  }
  while (queue.length) {
    const rel = queue.shift();
    if (seen.has(rel) || !all.has(rel)) continue;
    // las demos del kit (demo.html, _demo/) nunca forman parte de la página entregada
    if (rel !== page && /(^|\/)(_demo\/|demo\.html$)/.test(rel)) continue;
    seen.add(rel);
    if (!TEXT_EXT.has(path.extname(rel).toLowerCase())) continue;
    const base = path.posix.dirname(rel);
    const text = fs.readFileSync(path.join(root, rel), 'utf8');
    for (const c of candidates(text)) {
      for (const r of [path.posix.normalize(path.posix.join(base, c)), path.posix.normalize(c.replace(/^\/+/, ''))]) if (all.has(r)) queue.push(r);
    }
    // un módulo carga sus hermanos por plantilla (`${id}/moment.css`): se conserva su carpeta, sin imágenes
    if (/\.(m?js)$/.test(rel) && base.split('/').length >= 3) {
      for (const f of all) if (path.posix.dirname(f) === base && !IMG_EXT.has(path.extname(f).toLowerCase())) queue.push(f);
    }
  }
  return { all, seen };
}

const stripTags = (s) => s.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();

export function check(opts) {
  const root = path.resolve(opts.dir);
  const findings = [];
  const add = (level, id, msg) => findings.push({ level, id, msg });
  const pagePath = path.join(root, opts.page);
  if (!fs.existsSync(pagePath)) {
    add('FAIL', 'AF-PAGE', `no existe ${opts.page} en ${root}`);
    return { findings, fails: 1, pruned: [] };
  }
  const html = fs.readFileSync(pagePath, 'utf8');

  // AF-ASSETS
  const { all, seen } = referencedFiles(root, opts.page);
  const size = (f) => fs.statSync(path.join(root, f)).size;
  const unref = [...all].filter((f) => f.startsWith('assets/') && !seen.has(f));
  const unrefBytes = unref.reduce((s, f) => s + size(f), 0);
  const pruned = [];
  if (opts.prune) {
    for (const f of unref) { fs.rmSync(path.join(root, f)); pruned.push(f); }
    for (const d of [...new Set(unref.map((f) => path.posix.dirname(f)))].sort((a, b) => b.length - a.length)) {
      let cur = path.join(root, d);
      while (cur.startsWith(path.join(root, 'assets')) && fs.existsSync(cur) && fs.readdirSync(cur).length === 0) { fs.rmdirSync(cur); cur = path.dirname(cur); }
    }
  } else if (unref.length) {
    const mb = (unrefBytes / 1048576).toFixed(1);
    add(unrefBytes > UNREF_FAIL_BYTES ? 'FAIL' : 'WARN', 'AF-ASSETS', `${unref.length} archivos de assets/ sin usar (${mb} MB); corre af-check con --prune y vuelve a pasar el gate`);
  }
  const totalBytes = [...all].filter((f) => f.startsWith('assets/') && (opts.prune ? seen.has(f) : true)).reduce((s, f) => s + size(f), 0);
  if (totalBytes > opts.maxMb * 1048576) add('FAIL', 'AF-ASSETS', `assets/ pesa ${(totalBytes / 1048576).toFixed(1)} MB, el máximo es ${opts.maxMb} MB`);

  // AF-ASSUMED
  if (!opts.allowAssumed) {
    const bad = [];
    for (const m of html.matchAll(/<([a-z][\w-]*)\b[^>]*\bdata-assumed\b[^>]*>([\s\S]*?)<\/\1>/gi)) {
      const text = stripTags(m[2]);
      if (!PLACEHOLDER.test(text)) bad.push(text.slice(0, 40));
    }
    if (bad.length) add('FAIL', 'AF-ASSUMED', `${bad.length} datos supuestos se muestran como reales (${bad.slice(0, 4).join(' | ')}); muestra "por confirmar" o pide el dato`);
  }

  // AF-GATE
  const gateFile = path.join(root, '.taste-skill', 'gate.json');
  if (!fs.existsSync(gateFile)) add('FAIL', 'AF-GATE', 'el gate de taste-skill no se ha corrido (falta .taste-skill/gate.json)');
  else {
    let g;
    try { g = JSON.parse(fs.readFileSync(gateFile, 'utf8')); } catch (e) { g = null; add('FAIL', 'AF-GATE', `gate.json ilegible: ${e.message}`); }
    if (g) {
      const waived = new Set((Array.isArray(g.waived) ? g.waived : []).map((w) => (typeof w === 'string' ? w : w?.check)).filter(Boolean));
      const open = (g.found?.fails || []).map((f) => f.check).filter((c) => !waived.has(c));
      if (g.status === 'done') add('WARN', 'AF-GATE', `gate cerrado a mano (--done): ${g.doneReason || 'sin motivo'}; reporta los FAIL abiertos`);
      else if (g.status !== 'pass' || open.length) add('FAIL', 'AF-GATE', `gate en estado "${g.status}" con ${open.length} FAIL abiertos: ${[...new Set(open)].join(', ') || '-'}`);
    }
  }

  // AF-STAND-IN
  const stand = [...seen].filter((f) => /^assets\/img\/photo-m\d+/.test(f));
  if (stand.length) {
    const credits = path.join(root, 'credits.html');
    if (!fs.existsSync(credits)) add('FAIL', 'AF-STAND-IN', `${stand.length} fotos de stand-in sin credits.html`);
    else add('WARN', 'AF-STAND-IN', `${stand.length} fotos son stand-in de la librería: el cliente debe entregar las reales`);
  }

  return { findings, fails: findings.filter((f) => f.level === 'FAIL').length, pruned };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  let opts;
  try { opts = parseArgs(process.argv.slice(2)); } catch (e) { console.error(`af-check: ${e.message}`); process.exit(2); }
  const r = check(opts);
  if (opts.json) console.log(JSON.stringify(r));
  else {
    if (r.pruned.length) console.log(`AF-ASSETS: --prune borró ${r.pruned.length} archivos sin usar; vuelve a correr el gate`);
    for (const f of r.findings) console.log(`${f.level} ${f.id}: ${f.msg}`);
    console.log(r.fails ? `AF-CHECK: FAIL ${r.fails}` : 'AF-CHECK: PASS');
  }
  process.exit(r.fails ? 1 : 0);
}
