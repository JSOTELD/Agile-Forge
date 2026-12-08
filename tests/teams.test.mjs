// Equipos de trabajo predefinidos: catálogo, agentes invocables y selección por proyecto.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { api, action, newTask, ROOT } from './helpers.mjs';

const PLUGIN = path.join(ROOT, 'plugin', 'agileforge');
const catalog = JSON.parse(fs.readFileSync(path.join(PLUGIN, 'teams.json'), 'utf8'));
const packIds = (pack) => fs.readdirSync(path.join(PLUGIN, 'packs', pack)).filter((f) => f.endsWith('.md')).map((f) => f.slice(0, -3));
const state = async () => (await api('GET', 'index.php/state')).json;
const inTeam = (s) => s.roles.filter((r) => r.in_team).map((r) => r.id);

test('equipos: el catálogo solo usa roles que existen y todos pueden planificar y aprobar', () => {
  const known = new Set(['core', 'software', 'videojuegos', 'historias'].flatMap(packIds));
  assert.ok(catalog.teams.some((t) => t.id === catalog.default));
  assert.equal(new Set(catalog.teams.map((t) => t.id)).size, catalog.teams.length, 'ids de equipo repetidos');
  for (const team of catalog.teams) {
    for (const key of ['name', 'name_en', 'avatar', 'description', 'description_en']) assert.ok(team[key], `${team.id}: falta ${key}`);
    assert.equal(new Set(team.roles).size, team.roles.length, `${team.id}: roles repetidos`);
    for (const id of team.roles) assert.ok(known.has(id), `${team.id}: no existe el rol ${id}`);
    for (const id of ['director', 'project_manager', 'qa_security_guard']) assert.ok(team.roles.includes(id), `${team.id}: falta ${id}`);
  }
});

test('equipos: cada rol de videojuegos e historias está en sus equipos y tiene su agente invocable', () => {
  const rolesOf = (teamId) => catalog.teams.find((t) => t.id === teamId).roles;
  const games = packIds('videojuegos');
  const stories = packIds('historias');
  assert.equal(games.length, 12);
  assert.equal(stories.length, 12);
  for (const id of stories) assert.ok(rolesOf('historias').includes(id), `el equipo historias no incluye ${id}`);
  for (const id of [...games, ...stories]) {
    assert.ok(rolesOf('videojuegos').includes(id), `el equipo videojuegos no incluye ${id}`);
    const slug = id.replace(/_/g, '-');
    const agent = fs.readFileSync(path.join(PLUGIN, 'agents', `${slug}.md`), 'utf8');
    assert.match(agent, new RegExp(`^name: ${slug}\\s*$`, 'm'));
  }
});

test('update_team: solo desde el panel web y con datos válidos', async () => {
  assert.equal((await action('update_team', { team_id: 'videojuegos' })).status, 403);
  assert.equal((await action('update_team', { team_id: 'no_existe', client: 'web' })).status, 422);
  assert.equal((await action('update_team', { client: 'web' })).status, 422);
  assert.equal((await action('update_team', { team_id: 'videojuegos', project_id: 'proyecto-inexistente', client: 'web' })).status, 404);
});

test('update_team: cambia solo el proyecto activo y conserva visibles los roles con historias', async () => {
  const before = await state();
  const original = before.current_project.id;
  const originalTeam = before.team.active;
  assert.equal(before.team.catalog.length, catalog.teams.length);
  const p = await action('create_project', { name: 'Juego ' + Date.now(), client: 'web' });
  const pid = p.json.project_id;
  assert.ok(pid, p.text.slice(0, 200));
  try {
    await action('switch_project', { project_id: pid });
    const fresh = await state();
    assert.equal(fresh.team.active, catalog.default, 'un proyecto nuevo empieza con el equipo por defecto');
    assert.ok(!inTeam(fresh).includes('game_designer'));

    const ok = await action('update_team', { team_id: 'videojuegos_indie', client: 'web' });
    assert.equal(ok.status, 200, ok.text.slice(0, 200));
    assert.equal(ok.json.team_id, 'videojuegos_indie');

    const indie = catalog.teams.find((t) => t.id === 'videojuegos_indie').roles;
    const s = await state();
    assert.equal(s.team.active, 'videojuegos_indie');
    const visible = inTeam(s);
    for (const id of indie) assert.ok(visible.includes(id), `falta ${id}`);
    assert.ok(!visible.includes('legal_counsel'));
    assert.ok(s.roles.some((r) => r.id === 'legal_counsel'), 'la lista completa sigue disponible para el historial');

    await newTask({ assigned_to: 'legal_counsel' });
    assert.ok(inTeam(await state()).includes('legal_counsel'), 'un rol con historias no desaparece');
  } finally {
    await action('switch_project', { project_id: original });
  }
  assert.equal((await state()).team.active, originalTeam, 'el otro proyecto no cambia de equipo');
});

for (const role of ['gameplay_programmer', 'image_designer']) {
  test(`equipos: ${role} toma una historia`, async () => {
    const t = await newTask({ assigned_to: role });
    const c = await action('claim_task', { task_id: t.id, role_key: role });
    assert.equal(c.status, 200, c.text.slice(0, 200));
  });
}
