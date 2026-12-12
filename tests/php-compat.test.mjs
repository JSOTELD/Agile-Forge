// Compatibilidad con PHP 8.0, la versión mínima de la CI (.github/workflows/ci.yml).
// El PHP local suele ser más nuevo y no detecta estos errores: esta prueba los busca en el código.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function phpFiles(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...phpFiles(p));
    else if (e.name.endsWith('.php')) out.push(p);
  }
  return out;
}

const files = phpFiles(path.join(ROOT, 'api'));

test('ningún trait declara constantes (PHP < 8.2 da error fatal)', () => {
  const bad = [];
  for (const f of files) {
    const src = fs.readFileSync(f, 'utf8');
    if (!/^\s*trait\s+\w+/m.test(src)) continue;
    if (/^\s*(public|protected|private)?\s*const\s+\w+/m.test(src)) bad.push(path.relative(ROOT, f));
  }
  assert.deepEqual(bad, [], `traits con constantes: ${bad.join(', ')}`);
});

test('sin enum ni propiedades readonly (PHP 8.1+)', () => {
  const bad = [];
  for (const f of files) {
    const src = fs.readFileSync(f, 'utf8');
    if (/^\s*enum\s+\w+/m.test(src) || /\breadonly\s+(public|protected|private|\??\w+\s+\$)/.test(src)) {
      bad.push(path.relative(ROOT, f));
    }
  }
  assert.deepEqual(bad, [], `sintaxis de PHP 8.1+: ${bad.join(', ')}`);
});
