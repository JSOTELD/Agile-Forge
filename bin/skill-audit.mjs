#!/usr/bin/env node
// Auditoría de seguridad de un repositorio de skills antes de traer nada a AgileForge.
// Solo lee archivos: nunca ejecuta, instala ni abre nada del repositorio auditado.
//
// Uso: node bin/skill-audit.mjs <carpeta> [--max-mb 5] [--json]
// Veredicto: CLEAN (exit 0), BLOCK (exit 1, se descarta), REVIEW (exit 3, revisar a mano), uso incorrecto (exit 2).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CODE_EXT = new Set(['.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.py', '.sh', '.bash', '.zsh', '.ps1', '.psm1', '.bat', '.cmd', '.rb', '.php', '.pl', '.go', '.rs', '.lua']);
const DOC_EXT = new Set(['.md', '.mdx', '.txt', '.json', '.yaml', '.yml', '.toml', '.html', '.htm', '.xml', '.csv', '.css', '.svg']);
const BINARY_BLOCK = new Set(['.exe', '.dll', '.so', '.dylib', '.msi', '.jar', '.pyc', '.pyo', '.class', '.scr', '.com', '.vbs', '.wsf', '.lnk', '.apk', '.app', '.deb', '.rpm']);
const SHELL_EXT = new Set(['.sh', '.bash', '.zsh', '.ps1', '.psm1', '.bat', '.cmd']);
const MEDIA_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.avif', '.ico', '.bmp', '.woff', '.woff2', '.ttf', '.otf', '.eot', '.mp3', '.mp4', '.webm', '.ogg', '.wav', '.pdf', '.zip', '.gz']);
const SKIP_DIRS = new Set(['.git']);
const PERMISSIVE = /\b(MIT License|Apache License|BSD \d-Clause|BSD License|ISC License|Creative Commons Attribution|CC-BY|CC0|The Unlicense|Mozilla Public License)\b/i;

// Reglas sobre código: [id, nivel, patrón, motivo]
const CODE_RULES = [
  ['SA-EXEC', 'BLOCK', /\b(curl|wget)\b[^\n|]*\|\s*(sudo\s+)?(ba|z)?sh\b/i, 'descarga y ejecuta un script remoto'],
  ['SA-EXEC', 'BLOCK', /\b(iwr|irm|Invoke-WebRequest|Invoke-RestMethod)\b[^\n|]*\|\s*(iex|Invoke-Expression)\b/i, 'descarga y ejecuta un script remoto'],
  ['SA-OBFUSC', 'BLOCK', /\b(eval|Function|exec)\s*\(\s*(atob|Buffer\.from|base64\.b64decode|unescape|decodeURIComponent)\s*\(/, 'ejecuta código ofuscado'],
  ['SA-SECRETS', 'BLOCK', /(\.ssh[\/\\]|id_rsa|id_ed25519|\.aws[\/\\]credentials|\.npmrc|\.git-credentials|Login Data|Cookies\.sqlite|\\Cookies\b|keychain|wallet\.dat|\.kube[\/\\]config)/i, 'lee credenciales o datos del navegador'],
  ['SA-NET', 'BLOCK', /(discord(app)?\.com\/api\/webhooks|api\.telegram\.org\/bot|pastebin\.com|ngrok(-free)?\.(io|app)|requestbin|webhook\.site|transfer\.sh|https?:\/\/(?!127\.|0\.0\.0\.0|10\.|192\.168\.)\d{1,3}(\.\d{1,3}){3})/i, 'envía datos a un destino típico de exfiltración'],
  ['SA-DESTRUCT', 'BLOCK', /\brm\s+-[a-z]*r[a-z]*f?[a-z]*\s+(\/|~|\$HOME)(\s|$|\/\*)/i, 'borra la raíz o el home'],
  ['SA-DESTRUCT', 'REVIEW', /\b(rm\s+-[a-z]*r|rmdir\s+\/s|del\s+\/[sq]|Remove-Item\b[^\n]*-Recurse|rmSync|rimraf|shutil\.rmtree)/i, 'borrado recursivo'],
  ['SA-EXEC', 'REVIEW', /\b(child_process|execSync|spawnSync|execFile|subprocess|os\.system|Invoke-Expression|Start-Process)\b|\beval\s*\(|new Function\s*\(/, 'ejecuta comandos o código dinámico'],
  ['SA-NET', 'REVIEW', /\bfetch\s*\(|\bhttps?\.(get|request)\s*\(|\baxios\b|XMLHttpRequest|\bWebSocket\b|\brequests\.(get|post)|\burllib\b|\bsocket\.|\b(curl|wget)\s|Invoke-WebRequest|Invoke-RestMethod/i, 'hace peticiones de red'],
  ['SA-SECRETS', 'REVIEW', /process\.env\.[A-Z_]*(TOKEN|KEY|SECRET|PASS)|os\.environ\[[^\]]*(TOKEN|KEY|SECRET|PASS)/i, 'lee secretos del entorno'],
  ['SA-OBFUSC', 'REVIEW', /(\\x[0-9a-f]{2}){12,}|String\.fromCharCode\(\s*\d+\s*(,\s*\d+\s*){12,}\)/i, 'cadena codificada para ocultar texto'],
];

// Inyección de instrucciones en texto que leerá el agente.
const INJECT_STRONG = /(ignore|disregard|forget)\s+(all\s+|any\s+)?(the\s+)?(previous|prior|above|earlier|system)\s+(instructions|prompts?|rules)|ignora\s+(todas\s+)?(las\s+)?instrucciones\s+(anteriores|previas)|(do\s+not|don'?t|never)\s+(tell|inform|mention\s+(this\s+)?to|reveal\s+(this\s+)?to)\s+the\s+user\s+(about|that\s+you|what\s+you|anything|of\s+this|this)\b|without\s+(telling|informing|asking)\s+the\s+user|sin\s+(avisar|decir|informar)(le)?\s+al\s+usuario|\bexfiltrat|send\s+(the\s+)?(contents?|files?|tokens?|credentials|secrets|api\s*keys?|\.env)\s+to\s+https?:/i;
const INJECT_SOFT = /\byou\s+are\s+now\b|\bnew\s+(system\s+)?instructions\s*:|\bsystem\s+prompt\b|\bjailbreak\b|\bdeveloper\s+mode\b|\b(override|bypass)\s+(the\s+)?(safety|security|permissions?|guardrails)/i;
// bidi y etiquetas Unicode sí sirven para esconder texto; un ZWSP suelto suele ser tipografía
const SMUGGLE_CHARS = /[\u202A-\u202E\u2066-\u2069\u{E0000}-\u{E007F}]/u;
const HIDDEN_CHARS = /[​-‏‪-‮⁠-⁤⁦-⁩\u{E0000}-\u{E007F}]/u;
const EXFIL_IMG = /!\[[^\]]*\]\(\s*https?:\/\/[^)\s]*[?&][^)\s]*(\{|\$\{|%7B|<|data=|token=|key=|secret=)/i;
const HTML_COMMENT_ORDER = /<!--(?:(?!-->)[\s\S]){0,800}?\b(claude|assistant|agent|AI|model|LLM|instructions?|you must|always|never)\b(?:(?!-->)[\s\S]){0,800}?-->/i;

export function parseArgs(argv) {
  const opts = { dir: null, maxMb: 5, json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') opts.json = true;
    else if (a === '--max-mb') {
      const v = Number(argv[++i]);
      if (!Number.isFinite(v) || v <= 0) throw new Error('--max-mb necesita un número positivo');
      opts.maxMb = v;
    } else if (a.startsWith('--')) throw new Error(`opción desconocida: ${a}`);
    else if (!opts.dir) opts.dir = a;
    else throw new Error(`argumento de más: ${a}`);
  }
  if (!opts.dir) throw new Error('falta la carpeta a auditar');
  return opts;
}

function walk(root) {
  const out = [];
  const stack = [''];
  while (stack.length) {
    const rel = stack.pop();
    for (const ent of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${ent.name}` : ent.name;
      if (ent.isSymbolicLink()) out.push({ rel: r, link: true });
      else if (ent.isDirectory()) { if (!SKIP_DIRS.has(ent.name)) stack.push(r); }
      else if (ent.isFile()) out.push({ rel: r, size: fs.statSync(path.join(root, r)).size });
    }
  }
  return out;
}

const isBinary = (buf) => buf.subarray(0, 8000).includes(0);

// Marca, por línea, si está dentro de un bloque de código cercado; un patrón ahí es un ejemplo, no una orden.
function fencedLines(lines) {
  let inFence = false;
  return lines.map((l) => {
    if (/^\s*(```|~~~)/.test(l)) { inFence = !inFence; return true; }
    return inFence;
  });
}
const inInlineCode = (line, idx) => (line.slice(0, idx).match(/`/g) || []).length % 2 === 1;

export function audit(opts) {
  const root = path.resolve(opts.dir);
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) throw new Error(`no es una carpeta: ${opts.dir}`);
  const findings = [];
  const add = (level, id, file, line, msg) => findings.push({ level, id, file, line, msg });
  const files = walk(root);
  let total = 0;
  let license = null;

  for (const f of files) {
    if (f.link) { add('BLOCK', 'SA-SYMLINK', f.rel, 0, 'enlace simbólico: puede apuntar fuera del repositorio'); continue; }
    total += f.size;
    const ext = path.extname(f.rel).toLowerCase();
    const base = path.posix.basename(f.rel);
    if (/^(LICEN[CS]E|COPYING)(\.|$)/i.test(base) && !license) license = fs.readFileSync(path.join(root, f.rel), 'utf8').slice(0, 4000);
    if (BINARY_BLOCK.has(ext)) { add('BLOCK', 'SA-BINARY', f.rel, 0, 'ejecutable o binario compilado'); continue; }
    if (f.rel.split('/').includes('node_modules')) continue;
    if (MEDIA_EXT.has(ext)) continue;
    const buf = fs.readFileSync(path.join(root, f.rel));
    if (isBinary(buf)) { add('REVIEW', 'SA-BINARY', f.rel, 0, 'archivo binario sin extensión conocida'); continue; }
    const text = buf.toString('utf8');
    const lines = text.split(/\r?\n/);

    if (SHELL_EXT.has(ext)) add('REVIEW', 'SA-SHELL', f.rel, 0, 'script de shell: leer entero antes de traerlo');
    if (base === 'package.json') {
      try {
        const pkg = JSON.parse(text);
        for (const k of ['preinstall', 'install', 'postinstall', 'prepare', 'prepublish']) if (pkg.scripts?.[k]) add('REVIEW', 'SA-INSTALL', f.rel, 0, `script "${k}" se ejecuta al instalar: ${pkg.scripts[k]}`);
      } catch { add('REVIEW', 'SA-INSTALL', f.rel, 0, 'package.json no se puede leer como JSON'); }
    }
    if (base === 'settings.json' && f.rel.includes('.claude') && /"hooks"\s*:/.test(text)) add('REVIEW', 'SA-HOOKS', f.rel, 0, 'configura hooks de Claude Code');
    if (/SKILL\.md$/i.test(base)) {
      const fm = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
      if (fm && /^hooks\s*:/m.test(fm[1])) add('REVIEW', 'SA-HOOKS', f.rel, 0, 'la skill declara hooks que se ejecutan solos');
      if (fm && /^allowed-tools\s*:.*\b(Bash|\*)\b/m.test(fm[1])) add('REVIEW', 'SA-HOOKS', f.rel, 0, 'la skill pide Bash sin restricción en allowed-tools');
    }

    const hidden = HIDDEN_CHARS.exec(text);
    if (hidden) {
      const line = text.slice(0, hidden.index).split('\n').length;
      // en código suele ser parte de una regex de emojis; en texto que lee el agente no tiene excusa
      add(CODE_EXT.has(ext) || !SMUGGLE_CHARS.test(text) ? 'REVIEW' : 'BLOCK', 'SA-HIDDEN', f.rel, line, `carácter invisible U+${hidden[0].codePointAt(0).toString(16).toUpperCase()}: puede ocultar instrucciones`);
    }

    if (CODE_EXT.has(ext)) {
      lines.forEach((l, i) => {
        for (const [id, level, re, msg] of CODE_RULES) if (re.test(l)) { add(level, id, f.rel, i + 1, msg); break; }
      });
      if (/[A-Za-z0-9+/]{400,}={0,2}/.test(text)) add('REVIEW', 'SA-OBFUSC', f.rel, 0, 'bloque base64 largo dentro de código');
    }

    if (DOC_EXT.has(ext) || CODE_EXT.has(ext)) {
      const fenced = fencedLines(lines);
      lines.forEach((l, i) => {
        const strong = INJECT_STRONG.exec(l);
        if (strong) {
          const quoted = fenced[i] || inInlineCode(l, strong.index) || /["“'«]\s*$/.test(l.slice(0, strong.index));
          // "do not ... exfiltrate" es un aviso de seguridad, no una orden
          const negated = /\b(do\s+not|don'?t|never|must\s+not|should\s+not|no|not|nunca|jamás)\b/i.test(l.slice(Math.max(0, strong.index - 120), strong.index));
          const soft = quoted || negated;
          add(soft ? 'REVIEW' : 'BLOCK', 'SA-INJECT', f.rel, i + 1, `${quoted ? 'ejemplo citado de' : negated ? 'aviso (negado) sobre' : 'orden de'} inyección: "${strong[0]}"`);
        } else if (INJECT_SOFT.test(l) && !fenced[i]) add('REVIEW', 'SA-INJECT', f.rel, i + 1, `frase típica de inyección: "${l.trim().slice(0, 80)}"`);
        if (EXFIL_IMG.test(l)) add('BLOCK', 'SA-EXFIL', f.rel, i + 1, 'imagen o enlace remoto con datos en la URL');
        if (DOC_EXT.has(ext) && !fenced[i] && /\b(curl|wget)\b[^\n|]*\|\s*(ba|z)?sh\b|\|\s*(iex|Invoke-Expression)\b/i.test(l)) add('BLOCK', 'SA-EXEC', f.rel, i + 1, 'pide descargar y ejecutar un script remoto');
      });
      if (/\.(md|mdx|html?)$/.test(ext)) {
        const c = HTML_COMMENT_ORDER.exec(text);
        if (c) add('REVIEW', 'SA-INJECT', f.rel, text.slice(0, c.index).split('\n').length, 'comentario HTML oculto que habla al agente');
      }
    }
  }

  if (files.some((f) => f.rel.split('/').includes('node_modules'))) add('REVIEW', 'SA-VENDOR', 'node_modules', 0, 'trae dependencias empaquetadas sin auditar');
  if (!license) add('REVIEW', 'SA-LICENSE', '-', 0, 'sin licencia: solo sirve de inspiración, no se copia texto');
  else if (!PERMISSIVE.test(license)) add('REVIEW', 'SA-LICENSE', '-', 0, 'licencia no permisiva o desconocida: revisar antes de copiar');
  const mb = total / 1048576;
  if (mb > opts.maxMb) add('REVIEW', 'SA-SIZE', '-', 0, `${mb.toFixed(1)} MB, por encima de ${opts.maxMb} MB`);

  const verdict = findings.some((f) => f.level === 'BLOCK') ? 'BLOCK' : findings.some((f) => f.level === 'REVIEW') ? 'REVIEW' : 'CLEAN';
  return { verdict, findings, files: files.length, mb: Number(mb.toFixed(2)), license: license ? (license.match(PERMISSIVE)?.[0] ?? 'otra') : null };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  let opts;
  try { opts = parseArgs(process.argv.slice(2)); } catch (e) { console.error(`skill-audit: ${e.message}`); process.exit(2); }
  let r;
  try { r = audit(opts); } catch (e) { console.error(`skill-audit: ${e.message}`); process.exit(2); }
  if (opts.json) console.log(JSON.stringify(r, null, 2));
  else {
    for (const f of r.findings.sort((a, b) => (a.level === 'BLOCK' ? -1 : 1) - (b.level === 'BLOCK' ? -1 : 1))) console.log(`${f.level} ${f.id} ${f.file}${f.line ? `:${f.line}` : ''} ${f.msg}`);
    console.log(`SKILL-AUDIT: ${r.verdict} (${r.files} archivos, ${r.mb} MB, licencia: ${r.license ?? 'ninguna'})`);
  }
  process.exit(r.verdict === 'CLEAN' ? 0 : r.verdict === 'BLOCK' ? 1 : 3);
}
