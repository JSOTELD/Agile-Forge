#!/usr/bin/env node
/**
 * AgileForge — conecta el plugin de Claude Code (o cualquier cliente MCP) con este panel.
 * Uso: npm run connect [-- --url <url-api>] [-- --dry-run]
 *
 * 1. Lee AGILEFORGE_API_TOKEN (y AGILEFORGE_VIEW_TOKEN) del .env de este panel.
 * 2. Busca la URL de la API que responde con ese token: --url, AGILEFORGE_API_URL,
 *    php -S (http://127.0.0.1:8080/api) o Apache/XAMPP (http://localhost/<carpeta>/api).
 * 3. Escribe ~/.agileforge/config.json en UTF-8 sin BOM, conservando otras claves.
 * Nunca imprime el token.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const argVal = (name) => {
  const i = args.indexOf(name);
  if (i >= 0 && args[i + 1]) return args[i + 1];
  const eq = args.find((a) => a.startsWith(`${name}=`));
  return eq ? eq.slice(name.length + 1) : '';
};
const dryRun = args.includes('--dry-run');
const panelDir = path.resolve(argVal('--panel-dir') || ROOT);

function readNoBom(file) {
  return fs.readFileSync(file, 'utf8').replace(/^﻿/, '');
}

function parseEnv(file) {
  const out = {};
  for (const line of readNoBom(file).split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*)$/);
    if (!m) continue;
    let v = m[2];
    if (!/^["']/.test(v)) v = v.replace(/\s+#.*$/, '');
    v = v.trim().replace(/^["']|["']$/g, '').trim();
    if (v) out[m[1]] = v;
  }
  return out;
}

function fail(msg) {
  console.error(`✗ ${msg}`);
  process.exit(1);
}

const envFile = path.join(panelDir, '.env');
if (!fs.existsSync(envFile)) fail(`No existe ${envFile}. Ejecuta antes: npm run setup`);
const vars = parseEnv(envFile);
const apiToken = vars.AGILEFORGE_API_TOKEN || '';
const viewToken = vars.AGILEFORGE_VIEW_TOKEN || '';
if (!apiToken || /^(change|cambia|tu[_-]|your[_-]|xxx)/i.test(apiToken)) {
  fail(`AGILEFORGE_API_TOKEN falta o es un marcador en ${envFile}. Ejecuta antes: npm run setup`);
}

const candidates = [
  argVal('--url'),
  process.env.AGILEFORGE_API_URL || '',
  vars.AGILEFORGE_API_URL || '',
  'http://127.0.0.1:8080/api',
  `http://localhost/${encodeURIComponent(path.basename(panelDir))}/api`,
]
  .map((u) => u.trim().replace(/\/+$/, ''))
  .filter((u, i, all) => u && all.indexOf(u) === i);

async function probe(base) {
  const url = /\/index\.php$/.test(base) ? `${base}/sprint/status` : `${base}/index.php/sprint/status`;
  try {
    const res = await fetch(url, {
      headers: { Accept: 'application/json', Authorization: `Bearer ${apiToken}`, 'X-AgileForge-Token': apiToken },
      signal: AbortSignal.timeout(4000),
    });
    return res.status;
  } catch {
    return 0;
  }
}

let chosen = '';
for (const base of candidates) {
  const status = await probe(base);
  console.log(`  ${status === 200 ? '✓' : '·'} ${base}  ${status === 0 ? 'sin respuesta' : `HTTP ${status}`}`);
  if (status === 200) {
    chosen = base;
    break;
  }
}

if (!chosen) {
  chosen = candidates[0];
  console.log(`! Ninguna URL respondió con el token. Se guarda ${chosen}: arranca el panel (npm start o Apache)`);
  console.log('  y vuelve a ejecutar npm run connect, o indica la URL con: npm run connect -- --url <url-api>');
}

const cfgDir = path.join(os.homedir(), '.agileforge');
const cfgFile = path.join(cfgDir, 'config.json');
let current = {};
if (fs.existsSync(cfgFile)) {
  try {
    current = JSON.parse(readNoBom(cfgFile));
  } catch (e) {
    console.log(`! ${cfgFile} no era JSON válido (${e.message}); se reescribe.`);
  }
}
const next = { ...current, api_url: chosen, api_token: apiToken };
if (viewToken) next.view_token = viewToken;

if (dryRun) {
  console.log(`(dry-run) Se escribiría ${cfgFile} con api_url=${chosen} y el token del panel.`);
  process.exit(0);
}

fs.mkdirSync(cfgDir, { recursive: true });
fs.writeFileSync(cfgFile, `${JSON.stringify(next, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
console.log(`✓ ${cfgFile} listo (api_url=${chosen}; token del panel guardado, no se muestra).`);
console.log('  Reinicia Claude Code (en VS Code: Ctrl+Shift+P → Developer: Reload Window) y ejecuta /agileforge:start');
