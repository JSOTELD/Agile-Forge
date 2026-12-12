// Auto-refresco del tablero (assets/js/app.js): con varios directores moviendo historias el panel se
// refresca solo, pero nunca mientras el usuario escribe, tiene foco en una tarjeta o un modal abierto.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT } from './helpers.mjs';

const src = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'app.js'), 'utf8');
const fn = src.match(/function boardRefreshBlocked\(doc, tab\) \{[\s\S]*?\n\}/);

/** Ejecuta la función real de app.js en un contexto aislado. */
const ctx = vm.createContext({});
vm.runInContext(`${fn ? fn[0] : ''}; this.blocked = boardRefreshBlocked;`, ctx);

/** DOM mínimo: lo que la función consulta, configurable por caso. */
function doc({ hidden = false, active = null, openModal = false, drawerOpen = null } = {}) {
  return {
    hidden,
    activeElement: active,
    querySelector: () => (openModal ? {} : null),
    getElementById: (id) => (id === 'chat-drawer' && drawerOpen !== null
      ? { classList: { contains: (c) => c === 'translate-x-full' && !drawerOpen } }
      : null),
  };
}
const el = (tagName, inCard = false) => ({ tagName, closest: (sel) => (sel === '.kanban-card' && inCard ? {} : null) });

test('Refresco: la función de bloqueo existe en app.js y el intervalo la usa', () => {
  assert.ok(fn, 'boardRefreshBlocked no encontrada en app.js');
  assert.match(src, /boardRefreshBlocked\(document, currentTab\)/);
  assert.match(src, /fetchTeamData\(\{ silent: true \}\)/);
});

test('Refresco: corre en el tablero visible sin interacción en curso', () => {
  assert.equal(ctx.blocked(doc(), 'kanban'), false);
  assert.equal(ctx.blocked(doc({ active: el('BODY'), drawerOpen: false }), 'kanban'), false);
});

test('Refresco: se salta con pestaña oculta, fuera del tablero, escribiendo, en una tarjeta, con modal o chat', () => {
  assert.equal(ctx.blocked(doc({ hidden: true }), 'kanban'), true);
  assert.equal(ctx.blocked(doc(), 'ux'), true);
  for (const tag of ['INPUT', 'TEXTAREA', 'SELECT']) assert.equal(ctx.blocked(doc({ active: el(tag) }), 'kanban'), true, tag);
  assert.equal(ctx.blocked(doc({ active: el('BUTTON', true) }), 'kanban'), true);
  assert.equal(ctx.blocked(doc({ openModal: true }), 'kanban'), true);
  assert.equal(ctx.blocked(doc({ drawerOpen: true }), 'kanban'), true);
});
