#!/usr/bin/env node
// Banco de pruebas de coordinación entre varios directores IA trabajando a la vez sobre AgileForge.
// Uso: node bin/bench-directores.mjs [--out=archivo.json] [--agents=6] [--rounds=8]
//
// Levanta la API en un puerto libre contra una base SQLite TEMPORAL (AGILEFORGE_DB_PATH), igual que tests/run.mjs:
// nunca toca data/agileforge.sqlite. Simula N agentes (mitad Claude, mitad Gemini) que comparten rol y compiten
// por las mismas historias, archivos y estados. Cada escenario cuenta "oportunidades" y "fallos" de coordinación;
// el índice global (IFC) es fallos / oportunidades y sirve como métrica repetible antes y después de cada mejora.
import { spawn, spawnSync } from 'node:child_process';
import { createHmac } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name, def) => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : def;
};
const AGENTS = Math.max(2, Number(arg('agents', 6)));
const ROUNDS = Math.max(1, Number(arg('rounds', 8)));
const OUT = arg('out', '');
const php = process.env.AGILEFORGE_PHP || 'php';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'agileforge-bench-'));
const dbPath = path.join(tmp, 'bench.sqlite');
const env = { ...process.env, AGILEFORGE_DB_PATH: dbPath, AGILEFORGE_RATE_LIMIT: '100000', TMPDIR: tmp, TMP: tmp, TEMP: tmp };

function die(msg) {
  console.error(`[bench] ${msg}`);
  process.exit(1);
}

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

function readEnvFile() {
  const file = path.join(root, '.env');
  const vars = {};
  if (!fs.existsSync(file)) return vars;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) vars[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  return vars;
}

const mig = spawnSync(php, [path.join(root, 'bin', 'migrate.php')], { cwd: root, env, encoding: 'utf8' });
if (mig.status !== 0) die(`bin/migrate.php falló:\n${mig.stdout}\n${mig.stderr}`);
if (!fs.existsSync(dbPath)) die('La migración no creó la base temporal.');
const TOKEN = readEnvFile().AGILEFORGE_API_TOKEN;
if (!TOKEN) die('Falta AGILEFORGE_API_TOKEN en .env');
const WEB_PROOF = createHmac('sha256', TOKEN).update('agileforge-web-client-v1').digest('hex');

const port = await freePort();
const BASE = `http://127.0.0.1:${port}`;
// Varios procesos PHP en paralelo: el servidor embebido atiende una petición a la vez salvo PHP_CLI_SERVER_WORKERS.
const server = spawn(php, ['-S', `127.0.0.1:${port}`, '-t', root, path.join(root, 'router.php')], {
  cwd: root, env: { ...env, PHP_CLI_SERVER_WORKERS: '8' }, stdio: ['ignore', 'ignore', 'pipe'],
});
let serverLog = '';
server.stderr.on('data', (d) => { serverLog += d; });

const latencies = [];
let http5xx = 0;
let lockedErrors = 0;

async function api(method, route, body, web = false) {
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` };
  if (web) headers['X-AgileForge-Web-Proof'] = WEB_PROOF;
  // Cada director se autentica con la clave de su agent_id (el servidor no acepta un agent_id sin clave)
  if (!web && typeof body?.agent_id === 'string') {
    headers['X-AgileForge-Agent-Key'] = createHmac('sha256', TOKEN).update(`agent:${body.agent_id}`).digest('hex');
  }
  const t0 = performance.now();
  const res = await fetch(`${BASE}/api/${route}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  latencies.push(performance.now() - t0);
  if (res.status >= 500) http5xx += 1;
  if (/database is locked/i.test(text)) lockedErrors += 1;
  let json = null;
  try { json = JSON.parse(text); } catch { /* no JSON */ }
  return { status: res.status, json };
}

const action = (name, params, web = false) => api('POST', 'tasks.php', { action: name, ...params }, web);

let seq = 0;
async function newTask(role) {
  seq += 1;
  const r = await action('create_task', {
    title: `Historia de banco ${seq}`, assigned_to: role, story_points: 3, priority: 'media',
    user_story: 'Como director quiero coordinarme con otros directores', dod: 'Sin choques', client: 'web',
  }, true);
  const id = r.json?.task?.id ?? r.json?.id ?? r.json?.task_id;
  if (!id) die(`create_task no devolvió id: ${r.status} ${JSON.stringify(r.json)}`);
  return id;
}

// Directores simulados: mitad Claude, mitad Gemini; TODOS con el mismo rol (el caso real de varios directores).
const ROLE = 'backend_architect';
const agents = Array.from({ length: AGENTS }, (_, i) => ({
  client: i % 2 === 0 ? 'claude-code' : 'gemini-cli',
  agent_id: `${i % 2 === 0 ? 'claude' : 'gemini'}-director-${i + 1}`,
}));
const who = (a) => ({ role_key: ROLE, client: a.client, agent_id: a.agent_id });

const scenarios = [];
function record(key, title, opportunities, failures, detail = {}) {
  scenarios.push({ key, title, opportunities, failures, rate: opportunities ? failures / opportunities : 0, ...detail });
}

async function waitForServer() {
  for (let i = 0; i < 60; i++) {
    if (server.exitCode !== null) die('El servidor PHP terminó antes de arrancar.');
    try { await fetch(`${BASE}/api/index.php/state`); return; } catch { await new Promise((r) => setTimeout(r, 250)); }
  }
  die('El servidor PHP no respondió en 15 s.');
}

let exitCode = 0;
try {
  await waitForServer();

  // S1. Carrera por la misma historia: solo un director debe ganarla.
  {
    let failures = 0;
    for (let r = 0; r < ROUNDS; r++) {
      const id = await newTask(ROLE);
      const res = await Promise.all(agents.map((a) => api('POST', `tasks/${id}/claim`, who(a))));
      const winners = res.filter((x) => x.status === 200 && x.json?.success).length;
      failures += Math.max(0, winners - 1) + (winners === 0 ? 1 : 0);
    }
    record('S1_carrera_claim', 'Carrera de directores por la misma historia', ROUNDS * (AGENTS - 1), failures);
  }

  // S2. Cola de trabajo: cada director pide la siguiente historia y la toma hasta vaciar el backlog.
  {
    const ids = [];
    for (let i = 0; i < AGENTS * 3; i++) ids.push(await newTask(ROLE));
    const owners = new Map();
    let calls = 0;
    let conflicts = 0;
    let usedAtomic = false;
    const t0 = performance.now();
    await Promise.all(agents.map(async (a) => {
      for (let guard = 0; guard < ids.length * 4; guard++) {
        // Si el servidor ofrece la toma atómica (POST tasks/next/claim) se usa; si no (404), get_next + claim.
        let taskId = null;
        const atomic = await api('POST', 'tasks/next/claim', who(a));
        if (atomic.status !== 404) {
          calls += 1;
          usedAtomic = true;
          if (atomic.status === 200 && atomic.json?.success && atomic.json.task_id) taskId = atomic.json.task_id;
          else if (atomic.status === 200 && !atomic.json?.task_id) break; // cola vacía
          else { conflicts += 1; continue; }
        } else {
          const next = await api('GET', `tasks/next?role=${ROLE}`);
          calls += 1;
          const cand = next.json?.task?.id;
          if (!cand) break;
          const c = await api('POST', `tasks/${cand}/claim`, who(a));
          calls += 1;
          if (c.status === 200 && c.json?.success) taskId = cand; else { conflicts += 1; continue; }
        }
        owners.set(taskId, [...(owners.get(taskId) ?? []), a.agent_id]);
      }
    }));
    const ms = performance.now() - t0;
    const duplicates = [...owners.values()].filter((o) => o.length > 1).reduce((s, o) => s + o.length - 1, 0);
    const missing = ids.filter((id) => !owners.has(id)).length;
    const claims = [...owners.values()].reduce((n, o) => n + o.length, 0);
    record('S2_cola_duplicados', 'Tomas duplicadas (misma historia, varios directores) al vaciar la cola', Math.max(claims, ids.length), duplicates + missing, { claims, duplicates, missing });
    record('S2_cola_desperdicio', 'Llamadas desperdiciadas por conflicto al vaciar la cola', calls, conflicts, { calls, conflicts, ms: Math.round(ms), atomic: usedAtomic });
  }

  // S3. Otro director del mismo rol intenta mover, renovar, traspasar o liberar una historia ajena.
  {
    let opp = 0;
    let failures = 0;
    const steal = [];
    for (let r = 0; r < ROUNDS; r++) {
      const [owner, intruder] = [agents[0], agents[1 + (r % (AGENTS - 1))]];
      // Cada intento sobre una historia recién tomada: así un robo no condiciona al siguiente.
      const fresh = async () => {
        const id = await newTask(ROLE);
        await api('POST', `tasks/${id}/claim`, who(owner));
        await api('POST', `tasks/${id}/leases`, { ...who(owner), files: [`src/modulo-${r}-${id}.php`] });
        return id;
      };
      const tries = {};
      let id = await fresh();
      tries.estado = await action('update_task_status', { task_id: id, status: 'backlog', role: ROLE, client: intruder.client, agent_id: intruder.agent_id });
      id = await fresh();
      tries.heartbeat = await api('POST', `tasks/${id}/heartbeat`, who(intruder));
      id = await fresh();
      tries.handoff = await api('POST', `tasks/${id}/handoff`, { ...who(intruder), from_role: ROLE, to_role: 'frontend_master', completed: ['x'], remaining: ['y'] });
      id = await fresh();
      tries.liberar = await api('POST', `tasks/${id}/leases/release`, { ...who(intruder) });
      for (const [k, v] of Object.entries(tries)) {
        opp += 1;
        if (v.status === 200 && v.json?.success !== false) { failures += 1; steal.push(k); }
      }
    }
    const byKind = steal.reduce((m, k) => ({ ...m, [k]: (m[k] ?? 0) + 1 }), {});
    record('S3_robo_lock', 'Acciones de un director sobre una historia bloqueada por otro', opp, failures, { byKind });
  }

  // S4. Reservas de archivos: un director no debe reservar archivos sobre una historia que no tiene tomada,
  // y dos directores no deben obtener el mismo archivo a la vez.
  {
    let opp = 0;
    let failures = 0;
    for (let r = 0; r < ROUNDS; r++) {
      const ids = await Promise.all(agents.map(() => newTask(ROLE)));
      await Promise.all(agents.map((a, i) => api('POST', `tasks/${ids[i]}/claim`, who(a))));
      const file = `src/compartido-${r}.ts`;
      const res = await Promise.all(agents.map((a, i) => api('POST', `tasks/${ids[i]}/leases`, { ...who(a), files: [file] })));
      const winners = res.filter((x) => x.status === 200 && x.json?.success).length;
      opp += AGENTS - 1;
      failures += Math.max(0, winners - 1) + (winners === 0 ? 1 : 0);
      // Reserva sobre la historia de OTRO director
      const foreign = await api('POST', `tasks/${ids[0]}/leases`, { ...who(agents[1]), files: [`src/ajeno-${r}.ts`] });
      opp += 1;
      if (foreign.status === 200 && foreign.json?.success) failures += 1;
    }
    record('S4_reservas', 'Reservas de archivos simultáneas o ajenas', opp, failures);
  }

  // S5. Visibilidad: el panel debe poder decir QUÉ agente (no solo qué rol) tiene cada historia.
  {
    const id = await newTask(ROLE);
    await api('POST', `tasks/${id}/claim`, who(agents[1]));
    // El panel web (humano) ve el agent_id; otro director no lo aprende leyendo el tablero
    const t = await api('GET', `tasks/${id}`, undefined, true);
    const task = t.json?.task ?? t.json;
    const anon = await api('GET', `tasks/${id}`);
    const visible = JSON.stringify(task ?? {}).includes(agents[1].agent_id)
      && !JSON.stringify(anon.json ?? {}).includes(agents[1].agent_id);
    record('S5_visibilidad', 'El tablero muestra qué agente concreto tiene la historia', 1, visible ? 0 : 1);
  }
} catch (e) {
  console.error('[bench] error:', e);
  exitCode = 1;
} finally {
  server.kill();
}

const sorted = [...latencies].sort((a, b) => a - b);
const pct = (p) => (sorted.length ? Math.round(sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))]) : 0);
const phpErrors = serverLog.split('\n').filter((l) => /PHP (Warning|Notice|Deprecated|Fatal)|Uncaught/.test(l));
record('S6_errores', 'Respuestas 5xx, "database is locked" y avisos PHP', latencies.length, http5xx + lockedErrors + phpErrors.length, { http5xx, lockedErrors, phpWarnings: phpErrors.length });

const opp = scenarios.reduce((s, x) => s + x.opportunities, 0);
const fail = scenarios.reduce((s, x) => s + x.failures, 0);
// Índice compuesto: media de las tasas de fallo por escenario (cada escenario pesa lo mismo).
const ifc = scenarios.reduce((s, x) => s + x.rate, 0) / scenarios.length;
const report = {
  generated_at: new Date().toISOString(),
  agents: AGENTS, rounds: ROUNDS, role: ROLE,
  requests: latencies.length, latency_ms: { p50: pct(50), p95: pct(95), max: pct(100) },
  totals: { opportunities: opp, failures: fail },
  ifc: Number(ifc.toFixed(4)),
  scenarios,
};
for (const s of scenarios) console.log(`${s.key.padEnd(22)} ${String(s.failures).padStart(4)}/${String(s.opportunities).padEnd(5)} ${(s.rate * 100).toFixed(1).padStart(6)}%  ${s.title}`);
console.log(`IFC (índice de fallos de coordinación): ${(ifc * 100).toFixed(2)}%  ·  latencia p50 ${report.latency_ms.p50} ms · p95 ${report.latency_ms.p95} ms`);
if (OUT) fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(exitCode);
