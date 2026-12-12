// taste-skill en AgileForge: reglas de entrega y validador scripts/af-check.mjs.
// Cada caso arma una página mínima en una carpeta temporal; nunca toca el proyecto ni la base de datos.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { ROOT } from './helpers.mjs';

const SKILL = path.join(ROOT, 'plugin', 'agileforge', 'skills', 'taste-skill');
const CLI = path.join(SKILL, 'scripts', 'af-check.mjs');
const { check, parseArgs } = await import(pathToFileURL(CLI).href);

const GATE_PASS = { status: 'pass', found: { fails: [] }, waived: [] };

function site(files, gate = GATE_PASS) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'af-check-'));
  for (const [rel, body] of Object.entries(files)) {
    const file = path.join(dir, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, body);
  }
  if (gate) {
    fs.mkdirSync(path.join(dir, '.taste-skill'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.taste-skill', 'gate.json'), JSON.stringify(gate));
  }
  return dir;
}

const page = (body = '') => `<!doctype html><html><head><link rel="stylesheet" href="assets/system.css"><script type="module" src="assets/system.js"></script></head><body>${body}</body></html>`;
const BASE = {
  'index.html': page('<h1>Molienda</h1>'),
  'assets/system.css': '.hero{background:url("img/hero.webp")}',
  'assets/img/hero.webp': 'x',
  'assets/system.js': "import './motion/motion.js';",
  'assets/motion/motion.js': 'export {};',
};
const ids = (r) => r.findings.filter((f) => f.level === 'FAIL').map((f) => f.id);
const run = (dir, ...args) => check(parseArgs([dir, ...args]));

test('taste-skill: SKILL.md trae las reglas de entrega de AgileForge y el validador existe', () => {
  const md = fs.readFileSync(path.join(SKILL, 'SKILL.md'), 'utf8');
  assert.match(md, /^## AgileForge: reglas de entrega$/m);
  assert.ok(md.indexOf('## AgileForge: reglas de entrega') < md.indexOf('## House rules'), 'las reglas deben ir antes que las del upstream');
  for (const s of ['af-check.mjs <carpeta> --prune', 'por confirmar', '`GATE: OPEN` no es terminado', 'AF-CHECK: PASS', 'credits.html']) assert.ok(md.includes(s), `falta en SKILL.md: ${s}`);
  assert.ok(fs.existsSync(path.join(SKILL, 'LICENSE')), 'falta la licencia MIT del upstream');
});

test('taste-skill: todos los roles de diseño cargan la skill', () => {
  const PLUGIN = path.join(ROOT, 'plugin', 'agileforge');
  const files = [
    'agents/creative-director.md', 'agents/frontend.md', 'agents/concept-artist.md', 'agents/image-designer.md',
    'agents/motion-designer.md', 'agents/storyboard-artist.md', 'packs/core/creative_director.md', 'packs/core/frontend_master.md',
    'packs/historias/concept_artist.md', 'packs/historias/image_designer.md', 'packs/historias/motion_designer.md', 'packs/historias/storyboard_artist.md',
  ];
  for (const f of files) assert.match(fs.readFileSync(path.join(PLUGIN, f), 'utf8'), /^\s*-\s*taste-skill\s*$/m, `${f} no carga taste-skill`);
});

test('af-check: una página limpia con gate en PASS pasa', () => {
  const r = run(site(BASE));
  assert.deepEqual(ids(r), []);
  assert.equal(r.fails, 0);
});

test('af-check: assets sin usar fallan y --prune borra solo esos', () => {
  const dir = site({ ...BASE, 'assets/library/big.jpg': Buffer.alloc(600 * 1024), 'assets/unused.css': 'a{}' });
  assert.ok(ids(run(dir)).includes('AF-ASSETS'));
  const pruned = run(dir, '--prune');
  assert.deepEqual(pruned.pruned.sort(), ['assets/library/big.jpg', 'assets/unused.css']);
  assert.ok(!fs.existsSync(path.join(dir, 'assets', 'library')), 'la carpeta vacía debe desaparecer');
  for (const keep of ['assets/system.css', 'assets/img/hero.webp', 'assets/system.js', 'assets/motion/motion.js']) assert.ok(fs.existsSync(path.join(dir, keep)), `--prune borró ${keep}`);
  assert.deepEqual(ids(run(dir)), []);
});

test('af-check: unos pocos KB sin usar son aviso, no fallo', () => {
  const r = run(site({ ...BASE, 'assets/unused.css': 'a{}' }));
  assert.deepEqual(ids(r), []);
  assert.ok(r.findings.some((f) => f.level === 'WARN' && f.id === 'AF-ASSETS'));
});

test('af-check: assets por encima del límite fallan aunque se usen', () => {
  const dir = site({ ...BASE, 'assets/img/hero.webp': Buffer.alloc(2 * 1024 * 1024) });
  assert.deepEqual(ids(run(dir)), []);
  assert.ok(ids(run(dir, '--max-mb', '1')).includes('AF-ASSETS'));
});

test('af-check: un momento cargado por data-moment conserva su carpeta pero no sus demos', () => {
  const dir = site({
    ...BASE,
    'index.html': page('<section data-moment="photo-chapters"></section>'),
    'assets/moments/photo-chapters/moment.js': 'export {};',
    'assets/moments/photo-chapters/moment.css': '.c{}',
    'assets/moments/photo-chapters/demo.html': '<link href="../_demo/demo.css">',
    'assets/moments/_demo/demo.css': '.d{}',
    'assets/moments/word-highlight/moment.js': 'export {};',
  });
  const r = run(dir, '--prune');
  assert.deepEqual(r.pruned.sort(), ['assets/moments/_demo/demo.css', 'assets/moments/photo-chapters/demo.html', 'assets/moments/word-highlight/moment.js']);
  assert.ok(fs.existsSync(path.join(dir, 'assets/moments/photo-chapters/moment.css')));
});

test('af-check: un precio supuesto mostrado como real falla; "por confirmar" o --allow-assumed no', () => {
  const real = site({ ...BASE, 'index.html': page('<p>V60 <span data-assumed>S/ 14.50</span></p>') });
  const r = run(real);
  assert.ok(ids(r).includes('AF-ASSUMED'));
  assert.match(r.findings.find((f) => f.id === 'AF-ASSUMED').msg, /S\/ 14\.50/);
  assert.deepEqual(ids(run(real, '--allow-assumed')), []);
  assert.deepEqual(ids(run(site({ ...BASE, 'index.html': page('<p>V60 <span data-assumed>Precio por confirmar</span></p>') }))), []);
});

test('af-check: el gate tiene que haberse corrido y no dejar FAIL sin waiver', () => {
  assert.ok(ids(run(site(BASE, null))).includes('AF-GATE'));
  const open = { status: 'open', found: { fails: [{ check: 'hole' }, { check: 'heading-scale' }] }, waived: [] };
  const r = run(site(BASE, open));
  assert.ok(ids(r).includes('AF-GATE'));
  assert.match(r.findings.find((f) => f.id === 'AF-GATE').msg, /hole, heading-scale/);
  const waived = { status: 'pass', found: { fails: [{ check: 'hole' }] }, waived: [{ check: 'hole', reason: 'sección fijada a propósito' }] };
  assert.deepEqual(ids(run(site(BASE, waived))), []);
  const done = run(site(BASE, { status: 'done', doneReason: 'el cliente pidió entregar así', found: { fails: [] } }));
  assert.deepEqual(ids(done), []);
  assert.ok(done.findings.some((f) => f.level === 'WARN' && f.id === 'AF-GATE'));
});

test('af-check: las fotos stand-in exigen credits.html', () => {
  const files = { ...BASE, 'index.html': page('<img src="assets/img/photo-m123-960.jpg" alt="">'), 'assets/img/photo-m123-960.jpg': 'x' };
  assert.ok(ids(run(site(files))).includes('AF-STAND-IN'));
  const ok = run(site({ ...files, 'credits.html': '<p>Wikimedia Commons</p>' }));
  assert.deepEqual(ids(ok), []);
  assert.ok(ok.findings.some((f) => f.level === 'WARN' && f.id === 'AF-STAND-IN'));
});

test('af-check: la CLI devuelve 0 en PASS, 1 en FAIL y 2 en uso incorrecto', () => {
  const cli = (...a) => spawnSync(process.execPath, [CLI, ...a], { encoding: 'utf8' });
  const pass = cli(site(BASE));
  assert.equal(pass.status, 0);
  assert.match(pass.stdout, /AF-CHECK: PASS/);
  const fail = cli(site(BASE, null));
  assert.equal(fail.status, 1);
  assert.match(fail.stdout, /AF-CHECK: FAIL 1/);
  assert.equal(cli().status, 2);
  assert.equal(cli(site(BASE), '--nope').status, 2);
});
