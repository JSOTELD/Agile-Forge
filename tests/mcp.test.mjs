// Contrato de los servidores MCP que viajan dentro de los plugins (los bundles, no el código fuente).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BASE, TOKEN, VIEW_TOKEN, ROOT, newTask } from './helpers.mjs';

const CONTROL = path.join(ROOT, 'plugin', 'agileforge', 'server', 'agileforge-mcp.mjs');
const VISTA = path.join(ROOT, 'plugin', 'agileforge-vista', 'server', 'agileforge-vista-mcp.mjs');
const READ_TOOLS = ['get_overview', 'get_sprint_status', 'list_tasks', 'get_task', 'get_next_task', 'list_meetings', 'get_meeting', 'list_decisions', 'get_activity', 'get_role_brief', 'list_memories', 'get_memory', 'search_board', 'list_file_leases', 'list_standards', 'get_standard'];
const WRITE_TOOLS = ['create_task', 'claim_task', 'claim_next_task', 'heartbeat_task', 'submit_plan', 'approve_plan', 'link_git', 'import_prd', 'handoff_task', 'update_task_status', 'add_comment', 'submit_for_review', 'review_task', 'reserve_files', 'release_files', 'start_meeting', 'add_meeting_turn', 'close_meeting', 'record_decision', 'start_sprint', 'report_usage', 'remember', 'forget', 'list_projects', 'switch_project'];

/** Cliente MCP mínimo por stdio (JSON-RPC delimitado por saltos de línea). */
function connect(bundle, extraEnv, opts = {}) {
  const child = spawn(process.execPath, [bundle], {
    cwd: opts.cwd,
    env: { ...process.env, AGILEFORGE_API_URL: `${BASE}/api`, AGILEFORGE_HOME: '', AGILEFORGE_CLIENT: 'contract-test', ...extraEnv },
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  let buffer = '';
  let nextId = 1;
  const pending = new Map();
  child.stdout.on('data', (chunk) => {
    buffer += chunk;
    let nl;
    while ((nl = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (!line) continue;
      try {
        const msg = JSON.parse(line);
        if (msg.id !== undefined && pending.has(msg.id)) {
          pending.get(msg.id)(msg);
          pending.delete(msg.id);
        }
      } catch { /* línea que no es JSON */ }
    }
  });
  const request = (method, params = {}) => new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => reject(new Error(`MCP sin respuesta a ${method}`)), 20000);
    pending.set(id, (msg) => { clearTimeout(timer); resolve(msg); });
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  });
  const notify = (method) => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method })}\n`);
  return {
    async init() {
      const r = await request('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'contract-test', version: '1' } });
      notify('notifications/initialized');
      return r.result;
    },
    async tools() {
      return (await request('tools/list')).result.tools.map((t) => t.name);
    },
    async prompts() {
      return (await request('prompts/list')).result.prompts.map((p) => p.name);
    },
    async getPrompt(name, args = {}) {
      return (await request('prompts/get', { name, arguments: args })).result;
    },
    async resources() {
      return (await request('resources/list')).result.resources.map((r) => r.uri);
    },
    async readResource(uri) {
      return (await request('resources/read', { uri })).result;
    },
    async call(name, args = {}) {
      const r = await request('tools/call', { name, arguments: args });
      const text = (r.result?.content || []).map((c) => c.text || '').join('\n');
      return { isError: Boolean(r.error || r.result?.isError), text, structuredContent: r.result?.structuredContent };
    },
    /** Termina el proceso; la promesa se cumple al salir (libera su cwd en Windows). */
    close() {
      if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
      const exited = new Promise((resolve) => child.once('exit', resolve));
      child.kill();
      return exited;
    },
  };
}

test('MCP de control: versión, herramientas de lectura y de escritura', async () => {
  const mcp = connect(CONTROL, { AGILEFORGE_API_TOKEN: TOKEN });
  try {
    const info = await mcp.init();
    assert.equal(info.serverInfo.name, 'agileforge');
    assert.match(info.serverInfo.version, /^\d+\.\d+\.\d+$/);
    const tools = await mcp.tools();
    for (const t of [...READ_TOOLS, ...WRITE_TOOLS]) assert.ok(tools.includes(t), `falta la herramienta ${t}`);
  } finally {
    mcp.close();
  }
});

test('MCP de control: crea y lee una historia contra el tablero', async () => {
  const mcp = connect(CONTROL, { AGILEFORGE_API_TOKEN: TOKEN });
  try {
    await mcp.init();
    const t = await newTask({ title: 'Historia visible por MCP' });
    const got = await mcp.call('get_task', { task_id: t.id });
    assert.equal(got.isError, false, got.text.slice(0, 200));
    assert.ok(got.text.includes('Historia visible por MCP'));

    // Puntos fuera de Fibonacci: el esquema de la herramienta los rechaza
    const bad = await mcp.call('create_task', { title: 'Puntos inválidos', story_points: 4 });
    assert.equal(bad.isError, true);

    // Un cliente MCP no puede dar por completada una historia directamente
    const done = await mcp.call('update_task_status', { task_id: t.id, status: 'completada' });
    assert.equal(done.isError, true, 'el MCP completó una historia sin pasar por QA ni por la web');

    // Flujo MCP: claim -> submit_for_review -> espera min review -> review_task approve con verification
    await mcp.call('claim_task', { task_id: t.id, role_key: 'backend_architect' });
    const sub = await mcp.call('submit_for_review', {
      task_id: t.id,
      role_key: 'backend_architect',
      files_changed: [path.join(ROOT, 'api', 'Repository.php')],
      tests_run: ['npm test: 26 passed'],
      summary: 'Entrega formal de la historia con pruebas de contrato ejecutadas',
    });
    assert.equal(sub.isError, false, sub.text);

    // Esperar tiempo mínimo de revisión configurado en test (2s)
    await new Promise((r) => setTimeout(r, 2100));

    // QA aprueba vía MCP con bloque verification
    const rev = await mcp.call('review_task', {
      task_id: t.id,
      decision: 'approve',
      checklist: ['DoD verificada', 'Pruebas verdes'],
      reviewer_role: 'qa_security_guard',
      verification: {
        commands_run: ['npm test'],
        notes: 'Verificación técnica aprobada en el entorno de pruebas sin fallos.',
      },
    });
    assert.equal(rev.isError, false, rev.text);
    assert.ok(rev.text.includes('"revision"'));

    // Con firma humana activa, el MCP no puede completarla ni moverla
    const doneAfterQa = await mcp.call('update_task_status', { task_id: t.id, status: 'completada' });
    assert.equal(doneAfterQa.isError, true, 'el MCP completó una historia directamente con firma humana activa');
    const moveAfterQa = await mcp.call('update_task_status', { task_id: t.id, status: 'backlog' });
    assert.equal(moveAfterQa.isError, true, 'el MCP movió una historia con qa_approved');
  } finally {
    mcp.close();
  }
});

test('MCP de control: lista los proyectos y cambia el proyecto activo', async () => {
  const mcp = connect(CONTROL, { AGILEFORGE_API_TOKEN: TOKEN });
  try {
    await mcp.init();
    const listed = await mcp.call('list_projects');
    assert.equal(listed.isError, false, listed.text.slice(0, 200));
    const projects = JSON.parse(listed.text).projects;
    const active = projects.find((p) => Number(p.active) === 1);
    assert.ok(active, 'list_projects no indica el proyecto activo');

    const missing = await mcp.call('switch_project', { project_id: 'proyecto_inexistente_123' });
    assert.equal(missing.isError, true, 'switch_project aceptó un proyecto que no existe');

    // Se cambia al mismo proyecto activo para no alterar el estado del resto de pruebas
    const same = await mcp.call('switch_project', { project_id: active.id });
    assert.equal(same.isError, false, same.text.slice(0, 200));
    assert.equal(JSON.parse(same.text).project.id, active.id);
    const after = JSON.parse((await mcp.call('list_projects')).text).projects.filter((p) => Number(p.active) === 1);
    assert.deepEqual(after.map((p) => p.id), [active.id]);
  } finally {
    mcp.close();
  }
});

test('MCP de vista: solo lectura, sin ninguna herramienta de escritura', async () => {
  const mcp = connect(VISTA, { AGILEFORGE_VIEW_TOKEN: VIEW_TOKEN, AGILEFORGE_API_TOKEN: '' });
  try {
    const info = await mcp.init();
    assert.equal(info.serverInfo.name, 'agileforge-vista');
    const tools = await mcp.tools();
    for (const t of WRITE_TOOLS) assert.ok(!tools.includes(t), `el plugin de vista expone ${t}`);
    assert.ok(tools.includes('list_tasks'));
    const r = await mcp.call('list_tasks', {});
    assert.equal(r.isError, false, r.text.slice(0, 200));
  } finally {
    mcp.close();
  }
});

test('MCP de control en modo vista (AGILEFORGE_MODE=vista) no expone escritura', async () => {
  const mcp = connect(CONTROL, { AGILEFORGE_MODE: 'vista', AGILEFORGE_VIEW_TOKEN: VIEW_TOKEN, AGILEFORGE_API_TOKEN: '' });
  try {
    await mcp.init();
    const tools = await mcp.tools();
    for (const t of WRITE_TOOLS) assert.ok(!tools.includes(t), `modo vista expone ${t}`);
  } finally {
    mcp.close();
  }
});

test('MCP mejoras: toolsets selectivos (AGILEFORGE_TOOLSETS), prompts nativos y resources ampliados', async () => {
  const mcpFiltered = connect(CONTROL, { AGILEFORGE_API_TOKEN: TOKEN, AGILEFORGE_TOOLSETS: 'tasks,search' });
  try {
    await mcpFiltered.init();
    const tools = await mcpFiltered.tools();
    assert.ok(tools.includes('list_tasks'));
    assert.ok(tools.includes('search_board'));
    assert.ok(tools.includes('connection_info'));
    assert.ok(!tools.includes('start_meeting'), 'AGILEFORGE_TOOLSETS=tasks,search no debería exponer meetings');
    assert.ok(!tools.includes('switch_project'), 'AGILEFORGE_TOOLSETS=tasks,search no debería exponer projects');

    const info = await mcpFiltered.call('connection_info');
    assert.equal(info.isError, false);
    assert.ok(info.text.includes('search,tasks'));

    const prompts = await mcpFiltered.prompts();
    for (const p of ['pick-next-task', 'qa-review', 'handoff', 'plan-sprint', 'triage-bug']) {
      assert.ok(prompts.includes(p), `falta prompt MCP ${p}`);
    }
    const pr = await mcpFiltered.getPrompt('pick-next-task', { role_key: 'backend_architect' });
    assert.ok(pr.messages[0].content.text.includes('get_next_task'));

    const resources = await mcpFiltered.resources();
    assert.ok(resources.includes('agileforge://decisions'));
    assert.ok(resources.includes('agileforge://memories'));
    assert.ok(resources.includes('agileforge://leases'));
    const leasesRes = await mcpFiltered.readResource('agileforge://leases');
    assert.ok(leasesRes.contents[0].text.includes('"leases"'));
  } finally {
    mcpFiltered.close();
  }
});

test('MCP mejoras: dependencias (depends_on), get_next_task, search_board, file leases, heartbeat y handoff', async () => {
  const mcp = connect(CONTROL, { AGILEFORGE_API_TOKEN: TOKEN });
  try {
    await mcp.init();

    // 1. Crear historia base y historia dependiente
    const baseRes = await mcp.call('create_task', {
      title: 'Historia base token-search-xyz',
      assigned_to: 'backend_architect',
      user_story: 'Como dev, quiero una base, para desbloquear la siguiente',
      dod: 'Pruebas en verde',
      story_points: 2,
      priority: 'alta',
    });
    assert.equal(baseRes.isError, false, baseRes.text);
    const baseTask = JSON.parse(baseRes.text).task;

    const depRes = await mcp.call('create_task', {
      title: 'Historia bloqueada por base',
      assigned_to: 'backend_architect',
      user_story: 'Como dev, quiero depender de base, para respetar orden',
      dod: 'Pruebas en verde',
      story_points: 2,
      priority: 'critica',
      depends_on: [baseTask.id],
    });
    assert.equal(depRes.isError, false, depRes.text);
    const depTask = JSON.parse(depRes.text).task;
    assert.deepEqual(depTask.depends_on, [baseTask.id]);

    // 2. claim_task sobre la historia dependiente debe fallar con 409 (bloqueada)
    const blockedClaim = await mcp.call('claim_task', { task_id: depTask.id, role_key: 'backend_architect' });
    assert.equal(blockedClaim.isError, true, 'claim_task permitió tomar una historia con dependencia sin completar');
    assert.ok(blockedClaim.text.includes(baseTask.id));

    // 3. get_next_task debe devolver una historia desbloqueada (nunca depTask) y reportar blocked_count >= 1
    const nextRes = await mcp.call('get_next_task', { role: 'backend_architect' });
    assert.equal(nextRes.isError, false, nextRes.text);
    const nextData = JSON.parse(nextRes.text);
    assert.ok(nextData.task && nextData.task.id !== depTask.id, 'get_next_task devolvió una tarea bloqueada');
    assert.ok(nextData.blocked_count >= 1, 'get_next_task no contó la historia bloqueada');

    // 4. search_board encuentra la historia por texto
    const searchRes = await mcp.call('search_board', { query: 'token-search-xyz', scope: 'tasks' });
    assert.equal(searchRes.isError, false, searchRes.text);
    const searchData = JSON.parse(searchRes.text);
    assert.ok(searchData.results.some((r) => r.id === baseTask.id));

    // 5. Tomar baseTask, reservar archivo, detectar colisión desde otra tarea, renovar heartbeat y hacer handoff
    const claimBase = await mcp.call('claim_task', { task_id: baseTask.id, role_key: 'backend_architect' });
    assert.equal(claimBase.isError, false, claimBase.text);

    const leaseOk = await mcp.call('reserve_files', {
      task_id: baseTask.id,
      role_key: 'backend_architect',
      files: ['api/Repository.php'],
      branch: 'feat/test-lease',
    });
    assert.equal(leaseOk.isError, false, leaseOk.text);

    const leaseConflict = await mcp.call('reserve_files', {
      task_id: depTask.id,
      role_key: 'frontend_master',
      files: ['api/Repository.php'],
    });
    assert.equal(leaseConflict.isError, true, 'reserve_files permitió colisión sobre el mismo archivo');

    const hb = await mcp.call('heartbeat_task', { task_id: baseTask.id, role_key: 'backend_architect' });
    assert.equal(hb.isError, false, hb.text);
    assert.equal(JSON.parse(hb.text).leases_renewed, 1);

    const ho = await mcp.call('handoff_task', {
      task_id: baseTask.id,
      from_role: 'backend_architect',
      to_role: 'frontend_master',
      completed: 'Endpoint REST y pruebas unitarias listas',
      remaining: 'Conectar vista del tablero',
      files_touched: ['api/Repository.php'],
      commands_verified: ['npm test'],
    });
    assert.equal(ho.isError, false, ho.text);
    assert.equal(JSON.parse(ho.text).assigned_to, 'frontend_master');

    // El handoff debe haber liberado los leases automáticamente
    const leasesAfter = JSON.parse((await mcp.call('list_file_leases', { task_id: baseTask.id })).text);
    assert.equal(leasesAfter.count, 0, 'handoff_task no liberó los file leases');

    const reloaded = JSON.parse((await mcp.call('get_task', { task_id: baseTask.id })).text).task;
    assert.equal(reloaded.handoff.from_role, 'backend_architect');
    assert.equal(reloaded.handoff.to_role, 'frontend_master');
    assert.equal(reloaded.locked_by, null);
  } finally {
    mcp.close();
  }
});

test('MCP P2/P3: Plan Gate, import_prd, link_git, report_usage, structuredContent y MCP App UI', async () => {
  const mcp = connect(CONTROL, { AGILEFORGE_API_TOKEN: TOKEN });
  try {
    await mcp.init();

    // 1. import_prd con dependencia relativa (#0) + structuredContent
    const batch = await mcp.call('import_prd', {
      tasks: [
        { title: 'PRD Paso 1 esquema base', assigned_to: 'backend_architect', story_points: 2, priority: 'alta' },
        { title: 'PRD Paso 2 endpoint dependiente', assigned_to: 'backend_architect', story_points: 3, priority: 'media', depends_on: ['#0'] },
      ],
    });
    assert.equal(batch.isError, false, batch.text);
    assert.ok(batch.structuredContent && Array.isArray(batch.structuredContent.tasks), 'falta structuredContent en import_prd');
    const [t0, t1] = batch.structuredContent.tasks;
    assert.deepEqual(t1.depends_on, [t0.id]);

    // 2. Plan Approval Gate: claim_task -> submit_plan -> approve_plan (sin lock vigente no hay plan)
    const claimed = await mcp.call('claim_task', { task_id: t0.id, role_key: 'backend_architect' });
    assert.equal(claimed.isError, false, claimed.text);
    const planSub = await mcp.call('submit_plan', {
      task_id: t0.id,
      role_key: 'backend_architect',
      summary: 'Crear migración idempotente y pruebas de contrato en SQLite temporal',
      steps: ['Agregar columna', 'Ejecutar npm test'],
      files_to_touch: ['api/Database.php'],
      risks: ['Retrocompatibilidad con bases existentes'],
    });
    assert.equal(planSub.isError, false, planSub.text);
    assert.equal(planSub.structuredContent.plan.status, 'pending');

    // El mismo director (mismo agente MCP) no se revisa su propio plan cambiando de rol
    const selfApp = await mcp.call('approve_plan', { task_id: t0.id, decision: 'approve', reviewer_role: 'lead_architect' });
    assert.equal(selfApp.isError, true, 'el autor del plan se lo aprobó a sí mismo');
    const reviewer = connect(CONTROL, { AGILEFORGE_API_TOKEN: TOKEN, AGILEFORGE_AGENT_ID: 'revisor-contrato' });
    let planApp;
    try {
      await reviewer.init();
      planApp = await reviewer.call('approve_plan', {
        task_id: t0.id,
        decision: 'approve',
        reviewer_role: 'lead_architect',
        notes: 'Plan limpio y acotado',
      });
    } finally {
      reviewer.close();
    }
    assert.equal(planApp.isError, false, planApp.text);
    assert.equal(planApp.structuredContent.plan.status, 'approved');

    // 3. link_git (PR, issue, branch, worktree) + AUD-03 rechazo de esquema javascript:
    const badUrl = await mcp.call('link_git', { task_id: t0.id, pr_url: 'javascript:alert(1)' });
    assert.equal(badUrl.isError, true, 'link_git aceptó esquema javascript:');

    const linked = await mcp.call('link_git', {
      task_id: t0.id,
      branch: 'feat/prd-paso-1',
      worktree_path: '../wt-prd-1',
      pr_url: 'https://github.com/JSOTELD/Agile-Forge/pull/99',
      issue_number: 42,
    });
    assert.equal(linked.isError, false, linked.text);
    assert.equal(linked.structuredContent.git_meta.issue_number, 42);

    // AUD-02: verify_git bloquea path traversal en outside_workspace
    await mcp.call('claim_task', { task_id: t0.id, role_key: 'backend_architect' });
    const subTrav = await mcp.call('submit_for_review', {
      task_id: t0.id,
      role_key: 'backend_architect',
      files_changed: ['../../etc/passwd'],
      tests_run: ['npm test'],
      summary: 'Prueba de detección de path traversal fuera del workspace',
      verify_git: true,
    });
    assert.equal(subTrav.isError, false, subTrav.text);
    assert.deepEqual(subTrav.structuredContent.git_verification.outside_workspace, ['../../etc/passwd']);
    assert.equal(subTrav.structuredContent.git_verification.all_exist, false);

    // 4. report_usage (telemetría de tokens/costo externa)
    const usage = await mcp.call('report_usage', {
      provider: 'anthropic',
      model: 'claude-sonnet-4-6',
      role_key: 'backend_architect',
      task_id: t0.id,
      input_tokens: 1200,
      output_tokens: 450,
      estimated_cost_usd: 0.012,
    });
    assert.equal(usage.isError, false, usage.text);
    assert.equal(usage.structuredContent.usage.total_tokens, 1650);

    // 5. MCP App UI resource (ui://agileforge/board)
    const resources = await mcp.resources();
    assert.ok(resources.includes('ui://agileforge/board'), 'falta recurso MCP App ui://agileforge/board');
    const uiRes = await mcp.readResource('ui://agileforge/board');
    assert.equal(uiRes.contents[0].mimeType, 'text/html;profile=mcp-app');
    assert.ok(uiRes.contents[0].text.includes('<!doctype html>'));
    assert.ok(uiRes.contents[0].text.includes(t0.id));
  } finally {
    mcp.close();
  }
});

test('MCP P2: transporte Streamable HTTP (--http) responde /health y POST /mcp con auth Bearer', async () => {
  const httpToken = 'http-secret-test-token';
  const child = spawn(process.execPath, [CONTROL, '--http', '--port=0'], {
    env: {
      ...process.env,
      AGILEFORGE_API_URL: `${BASE}/api`,
      AGILEFORGE_API_TOKEN: TOKEN,
      AGILEFORGE_HOME: '',
      AGILEFORGE_MCP_HTTP_TOKEN: httpToken,
    },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  try {
    const url = await new Promise((resolve, reject) => {
      let buf = '';
      const timer = setTimeout(() => reject(new Error(`Timeout esperando Streamable HTTP: ${buf}`)), 15000);
      child.stderr.on('data', (chunk) => {
        buf += chunk.toString('utf8');
        const m = buf.match(/http:\/\/127\.0\.0\.1:(\d+)\/mcp/);
        if (m) {
          clearTimeout(timer);
          resolve(`http://127.0.0.1:${m[1]}`);
        }
      });
      child.once('exit', (code) => {
        clearTimeout(timer);
        reject(new Error(`Proceso HTTP salió con código ${code}: ${buf}`));
      });
    });

    const health = await fetch(`${url}/health`);
    assert.equal(health.status, 200);
    const hJson = await health.json();
    assert.equal(hJson.transport, 'streamable-http');

    // Sin Bearer token debe responder 401
    const unauth = await fetch(`${url}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'http-test', version: '1' } } }),
    });
    assert.equal(unauth.status, 401);

    // AUD-04: Origin externo debe responder 403 (anti DNS rebinding)
    const badOrigin = await fetch(`${url}/mcp`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'https://evil.example.com',
        authorization: `Bearer ${httpToken}`,
      },
      body: '{}',
    });
    assert.equal(badOrigin.status, 403);

    // Con Bearer token válido responde 200
    const initRes = await fetch(`${url}/mcp`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        authorization: `Bearer ${httpToken}`,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'http-test', version: '1' } } }),
    });
    assert.equal(initRes.status, 200);
    const bodyText = await initRes.text();
    assert.ok(bodyText.includes('agileforge'));
  } finally {
    child.kill();
  }
});

test('MCP Estándares (ISOs y marcos bajo demanda): list_standards, get_standard, role brief y modo vista', async () => {
  const mcp = connect(CONTROL, { AGILEFORGE_API_TOKEN: TOKEN });
  try {
    await mcp.init();

    // 1. Catálogo completo tiene los 11 módulos curados
    const all = await mcp.call('list_standards', {});
    assert.equal(all.isError, false, all.text);
    assert.equal(all.structuredContent.count, 11);

    // 2. Filtro por rol y por palabra clave (ej. ITIL / COBIT)
    const qaStds = await mcp.call('list_standards', { role: 'qa_security_guard' });
    assert.equal(qaStds.isError, false);
    const qaIds = qaStds.structuredContent.standards.map((s) => s.id);
    assert.ok(qaIds.includes('sec-iso27001-owasp-ssdf'));
    assert.ok(qaIds.includes('qa-iso29119-istqb'));

    const itilSearch = await mcp.call('list_standards', { query: 'itil' });
    assert.equal(itilSearch.isError, false);
    assert.ok(itilSearch.structuredContent.standards.some((s) => s.id === 'ops-itil4-iso20000-sre'));

    // 3. Lectura completa por ID y 404 para ID inexistente
    const detail = await mcp.call('get_standard', { standard_id: 'gov-cobit-iso38500' });
    assert.equal(detail.isError, false, detail.text);
    assert.ok(detail.structuredContent.standard.content.includes('COBIT'));

    const missing = await mcp.call('get_standard', { standard_id: 'no-existe-999' });
    assert.equal(missing.isError, true);

    // 4. get_role_brief expone los standards asignados al rol sin inflar el prompt
    const brief = await mcp.call('get_role_brief', { role_id: 'director' });
    assert.equal(brief.isError, false, brief.text);
    assert.ok(brief.structuredContent.brief.standards.includes('gov-cobit-iso38500'));

    // 5. Resource agileforge://standards
    const stdRes = await mcp.readResource('agileforge://standards');
    assert.ok(stdRes.contents[0].text.includes('sec-iso27001-owasp-ssdf'));
  } finally {
    mcp.close();
  }

  // 6. Token de vista también puede consultar estándares (solo lectura)
  const vista = connect(VISTA, { AGILEFORGE_VIEW_TOKEN: VIEW_TOKEN, AGILEFORGE_API_TOKEN: '' });
  try {
    await vista.init();
    const vList = await vista.call('list_standards', { role: 'legal_counsel' });
    assert.equal(vList.isError, false, vList.text);
    assert.ok(vList.text.includes('legal-iso27701-iso42001-oss'));
  } finally {
    vista.close();
  }
});

test('ask_agent sin motor de IA devuelve la ficha del rol para responder en su nombre', async (t) => {
  const mcp = connect(CONTROL, { AGILEFORGE_API_TOKEN: TOKEN, AGILEFORGE_ENGINE_TOOLS: 'on' });
  try {
    await mcp.init();
    const r = await mcp.call('ask_agent', { role_id: 'backend_architect', message: '¿Qué índice propones para la tabla de reservas?' });
    if (!r.isError && !r.text.includes('Ficha del rol')) {
      t.skip('esta instalación tiene un motor de IA configurado');
      return;
    }
    assert.equal(r.isError, false, r.text.slice(0, 300));
    assert.match(r.text, /no tiene motor de IA configurado/);
    assert.ok(r.text.includes('add_meeting_turn'));
    assert.ok(r.text.includes('¿Qué índice propones para la tabla de reservas?'));
    assert.ok(r.text.includes('Ficha del rol:'));
  } finally {
    mcp.close();
  }
});

/** Carpeta temporal fuera del repo que hace de HOME y de proyecto abierto (sin .env con token). */
function isolatedHome(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'af-home-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const env = {
    HOME: dir,
    USERPROFILE: dir,
    AGILEFORGE_API_TOKEN: '',
    AGILEFORGE_VIEW_TOKEN: '',
    AGILEFORGE_PROJECT_DIR: dir,
    CLAUDE_PROJECT_DIR: dir,
  };
  return { dir, env };
}

test('config.json con BOM UTF-8 (PowerShell 5.1) se lee: token y URL desde ~/.agileforge', async (t) => {
  const { dir, env } = isolatedHome(t);
  fs.mkdirSync(path.join(dir, '.agileforge'));
  const json = JSON.stringify({ api_url: `${BASE}/api`, api_token: TOKEN });
  fs.writeFileSync(path.join(dir, '.agileforge', 'config.json'), `\uFEFF${json}`, 'utf8');
  const mcp = connect(CONTROL, { ...env, AGILEFORGE_API_URL: '' }, { cwd: dir });
  try {
    await mcp.init();
    const info = JSON.parse((await mcp.call('connection_info')).text);
    assert.match(info.token, /^configurado/, 'el token de config.json con BOM debe cargarse');
    assert.match(info.url_origen, /config\.json$/);
    assert.equal(info.api, 'responde');
    assert.equal(info.aviso_config, undefined);
  } finally {
    await mcp.close();
  }
});

test('config.json inválido: connection_info avisa y explica cómo arreglarlo', async (t) => {
  const { dir, env } = isolatedHome(t);
  fs.mkdirSync(path.join(dir, '.agileforge'));
  fs.writeFileSync(path.join(dir, '.agileforge', 'config.json'), '{ api_url: sin comillas }', 'utf8');
  const mcp = connect(CONTROL, env, { cwd: dir });
  try {
    await mcp.init();
    const info = JSON.parse((await mcp.call('connection_info')).text);
    assert.equal(info.token, 'NO configurado');
    assert.match(info.aviso_config, /no es JSON válido/);
    assert.match(info.como_arreglar, /npm run connect/);
    assert.ok(!JSON.stringify(info).includes(TOKEN), 'nunca muestra el token');
  } finally {
    await mcp.close();
  }
});

test('npm run connect: escribe ~/.agileforge/config.json sin BOM con la URL que responde y conserva otras claves', async (t) => {
  const { dir, env } = isolatedHome(t);
  const panel = path.join(dir, 'panel');
  fs.mkdirSync(panel);
  fs.writeFileSync(path.join(panel, '.env'), `AGILEFORGE_API_TOKEN=${TOKEN}\nAGILEFORGE_VIEW_TOKEN=${VIEW_TOKEN}\n`, 'utf8');
  fs.mkdirSync(path.join(dir, '.agileforge'));
  fs.writeFileSync(path.join(dir, '.agileforge', 'config.json'), '\uFEFF{"agente":"conservar"}', 'utf8');
  const out = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(ROOT, 'bin', 'conectar-claude.mjs'), '--panel-dir', panel, '--url', 'http://127.0.0.1:9/api'], {
      env: { ...process.env, ...env, AGILEFORGE_API_URL: `${BASE}/api` },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let text = '';
    child.stdout.on('data', (d) => { text += d; });
    child.stderr.on('data', (d) => { text += d; });
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve(text) : reject(new Error(`exit ${code}: ${text}`))));
  });
  assert.ok(!out.includes(TOKEN), 'la salida nunca muestra el token');
  const raw = fs.readFileSync(path.join(dir, '.agileforge', 'config.json'));
  assert.notDeepEqual([...raw.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'sin BOM');
  const cfg = JSON.parse(raw.toString('utf8'));
  assert.equal(cfg.api_url, `${BASE}/api`, 'elige la primera URL que responde con el token');
  assert.equal(cfg.api_token, TOKEN);
  assert.equal(cfg.view_token, VIEW_TOKEN);
  assert.equal(cfg.agente, 'conservar');
});
