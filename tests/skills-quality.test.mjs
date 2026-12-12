// Calidad de las skills auditadas del plugin AgileForge (docs/skills-audit/CRITERIOS.md).
// Cada SKILL.md con la marca <!-- af-audit: familia-N --> debe cumplir los criterios de integración C.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SKILLS = path.join(ROOT, 'plugin', 'agileforge', 'skills');
const AUDIT = path.join(ROOT, 'bin', 'skill-audit.mjs');
const MAX_LINES = 120;
// Skills completas importadas de upstream que tienen su propia batería de pruebas.
const EXEMPT = new Set(['taste-skill', 'hallmark']);

const ids = fs.readdirSync(SKILLS).filter((d) => fs.existsSync(path.join(SKILLS, d, 'SKILL.md')));
const read = (id) => fs.readFileSync(path.join(SKILLS, id, 'SKILL.md'), 'utf8').replace(/\r\n/g, '\n');
const audited = ids.filter((id) => /<!-- af-audit: familia-\d+ -->/.test(read(id)));

function frontmatter(src) {
  const m = src.match(/^---\n([\s\S]*?)\n---\n/);
  if (!m) return null;
  const out = {};
  for (const line of m[1].split('\n')) {
    const kv = line.match(/^([a-z_]+):\s*(.*)$/);
    if (kv) out[kv[1]] = kv[2].replace(/^"(.*)"$/, '$1');
  }
  return out;
}

// Las exentas (importadas upstream) no siguen el formato AgileForge, pero sí el límite de
// líneas: el detalle va en references/ (progressive disclosure).
for (const id of EXEMPT) {
  test(`skill exenta ${id}: SKILL.md cabe en ${MAX_LINES} líneas`, () => {
    const lines = read(id).split('\n').length;
    assert.ok(lines <= MAX_LINES, `${lines} líneas (máximo ${MAX_LINES})`);
  });
}

test('hay skills auditadas', () => {
  assert.ok(audited.length > 0, 'ninguna skill tiene la marca af-audit');
});

test('todas las skills del plugin están auditadas (salvo las exentas)', () => {
  const missing = ids.filter((id) => !EXEMPT.has(id) && !audited.includes(id));
  assert.deepEqual(missing, [], `skills sin auditar: ${missing.join(', ')}`);
});

for (const id of audited) {
  test(`skill ${id}: cumple los criterios de integración`, () => {
    const src = read(id);
    const fm = frontmatter(src);
    assert.ok(fm, 'sin frontmatter');
    assert.equal(fm.name, id, 'name distinto de la carpeta');
    assert.ok((fm.description || '').length >= 60, 'description corta: no dice cuándo usarla');
    assert.match(fm.description, /[Úú]sala|Usar cuando|cuando/i, 'description sin disparador');
    assert.equal(fm.status, 'active', 'status no es active');
    assert.ok(!/Habilidad técnica especializada dentro del catálogo/.test(src), 'sigue siendo un stub genérico');
    assert.match(src, /^## Reglas AgileForge$/m, 'falta ## Reglas AgileForge');
    assert.match(src, /^## Fuentes y licencias$/m, 'falta ## Fuentes y licencias');
    assert.match(src, /submit_for_review/, 'no menciona submit_for_review');
    const lines = src.split('\n').length;
    assert.ok(lines <= MAX_LINES, `${lines} líneas (máximo ${MAX_LINES})`);
    const scripts = path.join(SKILLS, id, 'scripts');
    if (fs.existsSync(scripts)) {
      const foreign = fs.readdirSync(scripts).filter((f) => !f.startsWith('af-'));
      assert.deepEqual(foreign, [], 'scripts externos copiados (solo se permiten af-*)');
    }
  });

  test(`skill ${id}: skill-audit no la bloquea`, () => {
    const r = spawnSync(process.execPath, [AUDIT, path.join(SKILLS, id), '--json'], { encoding: 'utf8' });
    assert.notEqual(r.status, 1, `skill-audit BLOCK:\n${r.stdout}`);
    assert.notEqual(r.status, 2, `skill-audit error de uso:\n${r.stderr}`);
  });
}

test('tailwind-mastery cubre Tailwind v4', () => {
  const src = read('tailwind-mastery');
  assert.match(src, /@theme/);
  assert.match(src, /@import "tailwindcss"/);
  assert.match(src, /@custom-variant dark/);
});

test('ui-ux-pro-max distingue WCAG 2.5.8 (24px) del estándar AgileForge (44px)', () => {
  const src = read('ui-ux-pro-max');
  assert.match(src, /2\.5\.8/);
  assert.match(src, /24/);
  assert.match(src, /44/);
});

test('cada familia auditada tiene su informe', () => {
  const fams = new Set(audited.map((id) => read(id).match(/familia-(\d+)/)[1]));
  for (const f of fams) {
    assert.ok(fs.existsSync(path.join(ROOT, 'docs', 'skills-audit', `familia-${f}.md`)), `falta docs/skills-audit/familia-${f}.md`);
  }
});
