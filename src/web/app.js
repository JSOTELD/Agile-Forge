const token = document.querySelector('meta[name="agileforge-token"]')?.content || '';
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const state = {
  overview: null,
  sprint: null,
  roles: [],
  standards: [],
  decisions: [],
  memories: [],
  meetings: [],
  messages: [],
  projects: [],
  humanSignoff: true,
  theme: localStorage.getItem('af4_theme') || 'obsidian',
};

function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove('show'), 3200);
}

async function api(url, opts = {}) {
  const res = await fetch(url, {
    ...opts,
    headers: { 'X-AgileForge-Token': token, 'Content-Type': 'application/json', ...(opts.headers || {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

function avatarUrl(roleId) {
  const suffix = state.theme === 'light' ? '-light' : '';
  return `/assets/brand/avatars/${encodeURIComponent(roleId)}${suffix}.png`;
}

function applyTheme(theme) {
  state.theme = theme;
  localStorage.setItem('af4_theme', theme);
  document.documentElement.className = `theme-${theme}`;
  document.getElementById('themeSelect').value = theme;
  document.getElementById('brandLogo').src = theme === 'light'
    ? '/assets/brand/logo-agileforge.png'
    : '/assets/brand/logo-agileforge-dark.png';
  renderBoard();
  renderTeam();
}

function openModal(title, html) {
  document.getElementById('modalTitle').textContent = title;
  document.getElementById('modalBody').innerHTML = html;
  document.getElementById('modalBackdrop').classList.add('open');
}
function closeModal() {
  document.getElementById('modalBackdrop').classList.remove('open');
}
document.getElementById('modalClose').onclick = closeModal;
document.getElementById('modalBackdrop').onclick = (e) => { if (e.target.id === 'modalBackdrop') closeModal(); };

function switchTab(name) {
  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === `tab-${name}`));
}
document.querySelectorAll('.tabs button').forEach((b) => (b.onclick = () => switchTab(b.dataset.tab)));

function renderSprint() {
  const sp = state.sprint;
  if (!sp) return;
  document.getElementById('sprintName').textContent = sp.sprint?.name || 'Sprint activo';
  document.getElementById('sprintGoal').textContent = sp.sprint?.goal || 'Sin objetivo definido';
  document.getElementById('sprintPts').textContent = `${sp.completed_points} / ${sp.total_points} pts`;
  document.getElementById('sprintPct').textContent = `${sp.progress_percent}%`;
  document.getElementById('sprintFill').style.width = `${sp.progress_percent}%`;
  const c = sp.costs_summary || { calls: 0, total_tokens: 0, total_cost_usd: 0 };
  document.getElementById('costPill').textContent = `💰 IA: ${c.calls} · ${c.total_tokens.toLocaleString()} tok · $${c.total_cost_usd.toFixed(4)}`;
  document.getElementById('leasePill').textContent = `🔒 Leases: ${state.overview?.leases?.length || 0}`;
  document.getElementById('signoffBtn').textContent = `✍️ Firma Humana: ${state.humanSignoff ? 'ON' : 'OFF'}`;
}

function renderBoard() {
  const board = document.getElementById('kanbanBoard');
  if (!state.overview) return;
  const q = document.getElementById('filterSearch').value.trim().toLowerCase();
  const roleF = document.getElementById('filterRole').value;
  const prioF = document.getElementById('filterPrio').value;
  const tasks = (state.overview.tasks || []).filter((t) => {
    if (q && !`${t.id} ${t.title} ${t.assigned_to}`.toLowerCase().includes(q)) return false;
    if (roleF && t.assigned_to !== roleF) return false;
    if (prioF && t.priority !== prioF) return false;
    return true;
  });

  const cols = [
    ['backlog', 'Backlog'],
    ['en_progreso', 'En Progreso'],
    ['revision', 'Revisión QA'],
    ['completada', 'Completada'],
  ];

  board.innerHTML = cols.map(([key, label]) => {
    const items = tasks.filter((t) => t.status === key);
    return `<section class="col">
      <div class="col-head"><span>${label}</span><span class="col-count">${items.length}</span></div>
      ${items.map((t) => `<article class="card" data-task="${esc(t.id)}">
        <div class="card-top">
          <span class="card-id">${esc(t.id)}</span>
          <span class="b p-${esc(t.priority)}">${esc(t.priority)}</span>
        </div>
        <div class="card-title">${esc(t.title)}</div>
        <div class="card-agent">
          <img class="avatar-sm" src="${avatarUrl(t.assigned_to)}" onerror="this.style.display='none'" alt="" />
          <span>${esc(t.assigned_to)}</span>
        </div>
        <div class="badges">
          <span class="b">${esc(t.story_points)} pts</span>
          ${t.locked_by ? `<span class="b lock">🔒 ${esc(t.locked_by)}</span>` : ''}
          ${t.plan_status ? `<span class="b ${t.plan_status === 'approved' ? 'ok' : ''}">📋 ${esc(t.plan_status)}</span>` : ''}
          ${t.has_handoff ? `<span class="b">🤝 handoff</span>` : ''}
          ${t.depends_on?.length ? `<span class="b">⛓ ${esc(t.depends_on.join(','))}</span>` : ''}
        </div>
      </article>`).join('') || '<div class="pill">Sin historias</div>'}
    </section>`;
  }).join('');

  board.querySelectorAll('[data-task]').forEach((el) => {
    el.onclick = () => openTaskDetail(el.dataset.task);
  });
}

async function openTaskDetail(taskId) {
  try {
    const { task } = await api(`/api/tasks/${encodeURIComponent(taskId)}`);
    const actions = [];
    if (task.status === 'backlog') actions.push(`<button id="actClaim" class="btn-primary btn-sm">🔒 Tomar (${esc(task.assigned_to)})</button>`);
    if (task.status === 'revision') actions.push(`<button id="actSignoff" class="btn-ok btn-sm">✓ Firma Humana (Completar)</button>`);
    if (task.status !== 'backlog' && task.status !== 'completada') actions.push(`<button id="actBacklog" class="btn-sm">↩ Devolver a Backlog</button>`);

    openModal(`${task.id} · ${task.title}`, `
      <div class="badges" style="margin-bottom:12px">
        <span class="b">${esc(task.status)}</span>
        <span class="b p-${esc(task.priority)}">${esc(task.priority)}</span>
        <span class="b">${task.story_points} pts</span>
        <span class="b">Rol: ${esc(task.assigned_to)}</span>
        ${task.locked_by ? `<span class="b lock">🔒 Lock: ${esc(task.locked_by)}</span>` : ''}
        ${task.depends_on?.length ? `<span class="b">⛓ Depende de: ${esc(task.depends_on.join(', '))}</span>` : ''}
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px">${actions.join('')}</div>
      <div class="form-row"><label>Historia de Usuario</label><div>${esc(task.user_story || 'Sin descripción')}</div></div>
      <div class="form-row"><label>Definition of Done</label><div>${esc(task.dod || '')}</div></div>
      ${task.plan ? `<div class="form-row"><label>Plan Approval Gate (${esc(task.plan.status)})</label><pre class="md">${esc(JSON.stringify(task.plan, null, 2))}</pre></div>` : ''}
      ${task.handoff ? `<div class="form-row"><label>Último Handoff (${esc(task.handoff.from_role)} → ${esc(task.handoff.to_role || '-')})</label><pre class="md">Hecho: ${esc(task.handoff.completed)}\nPendiente: ${esc(task.handoff.remaining)}</pre></div>` : ''}
      ${task.git_meta ? `<div class="form-row"><label>Git / GitHub</label><pre class="md">${esc(JSON.stringify(task.git_meta, null, 2))}</pre></div>` : ''}
      <div class="form-row">
        <label>Comentarios (${task.comments?.length || 0})</label>
        <div>${(task.comments || []).map((c) => `<div class="card" style="cursor:default"><div class="card-id">${esc(c.avatar)} ${esc(c.author_name)}</div><div>${esc(c.content)}</div></div>`).join('') || '<span class="pill">Sin comentarios</span>'}</div>
      </div>
      <div style="display:flex;gap:8px;margin-top:8px">
        <input id="newCommentText" placeholder="Añadir comentario..." style="flex:1" />
        <button id="sendCommentBtn" class="btn-sm">Comentar</button>
      </div>
    `);

    document.getElementById('actClaim')?.addEventListener('click', async () => {
      try { await api(`/api/tasks/${encodeURIComponent(task.id)}/claim`, { method: 'POST', body: JSON.stringify({ role_key: task.assigned_to, client: 'web' }) }); toast(`Historia ${task.id} tomada`); closeModal(); refreshAll(); }
      catch (e) { toast(e.message); }
    });
    document.getElementById('actSignoff')?.addEventListener('click', async () => {
      try { await api(`/api/tasks/${encodeURIComponent(task.id)}/status`, { method: 'POST', body: JSON.stringify({ status: 'completada', note: 'Firma humana aprobada en panel v4', client: 'web' }) }); toast(`Historia ${task.id} completada`); closeModal(); refreshAll(); }
      catch (e) { toast(e.message); }
    });
    document.getElementById('actBacklog')?.addEventListener('click', async () => {
      try { await api(`/api/tasks/${encodeURIComponent(task.id)}/status`, { method: 'POST', body: JSON.stringify({ status: 'backlog', note: 'Devuelta a backlog desde panel', client: 'web' }) }); toast(`Historia ${task.id} en backlog`); closeModal(); refreshAll(); }
      catch (e) { toast(e.message); }
    });
    document.getElementById('sendCommentBtn').onclick = async () => {
      const content = document.getElementById('newCommentText').value.trim();
      if (!content) return;
      await api(`/api/tasks/${encodeURIComponent(task.id)}/comments`, { method: 'POST', body: JSON.stringify({ content, role: 'project_manager', client: 'web' }) });
      openTaskDetail(task.id);
    };
  } catch (e) {
    toast(e.message);
  }
}

function renderTeam() {
  const grid = document.getElementById('teamGrid');
  grid.innerHTML = state.roles.map((r) => `
    <article class="agent-card">
      <div class="agent-head">
        <img class="avatar-lg" src="${avatarUrl(r.id)}" onerror="this.style.display='none'" alt="${esc(r.name)}" />
        <div>
          <div class="agent-name">${esc(r.name)}</div>
          <div class="agent-sub">${esc(r.id)} · pack <code>${esc(r.pack)}</code></div>
        </div>
      </div>
      <div style="font-size:12.5px;color:var(--fg-muted)">${esc(r.specialty || r.description)}</div>
      <div class="badges">${(r.capabilities || []).map((c) => `<span class="b">${esc(c)}</span>`).join('') || '<span class="b">solo lectura</span>'}</div>
      <div class="badges">${(r.standards || []).map((s) => `<button class="chip-btn" data-open-std="${esc(s)}">📚 ${esc(s)}</button>`).join('')}</div>
    </article>
  `).join('');

  grid.querySelectorAll('[data-open-std]').forEach((b) => {
    b.onclick = () => { switchTab('standards'); loadStandard(b.dataset.openStd); };
  });
}

function renderStandards() {
  const q = document.getElementById('stdSearch').value.trim().toLowerCase();
  const rf = document.getElementById('stdRoleFilter').value;
  const list = state.standards.filter((s) => {
    if (rf && !(s.roles || []).includes(rf)) return false;
    if (q && !`${s.id} ${s.title} ${(s.frameworks || []).join(' ')} ${s.when_to_use}`.toLowerCase().includes(q)) return false;
    return true;
  });
  const el = document.getElementById('stdList');
  el.innerHTML = list.map((s) => `
    <div class="card" data-std="${esc(s.id)}">
      <div class="card-id">${esc(s.id)}</div>
      <div class="card-title">${esc(s.title)}</div>
      <div style="font-size:12px;color:var(--fg-muted);margin-bottom:6px">${esc(s.when_to_use)}</div>
      <div class="badges">${(s.roles || []).map((r) => `<span class="b">${esc(r)}</span>`).join('')}</div>
    </div>
  `).join('') || '<div class="pill">Sin coincidencias</div>';
  el.querySelectorAll('[data-std]').forEach((c) => (c.onclick = () => loadStandard(c.dataset.std)));
}

async function loadStandard(id) {
  try {
    const { standard } = await api(`/api/standards/${encodeURIComponent(id)}`);
    document.getElementById('stdDetailTitle').textContent = `${standard.id} — ${standard.title}`;
    document.getElementById('stdDetail').textContent = standard.content;
  } catch (e) { toast(e.message); }
}

function renderKnowledge() {
  document.getElementById('adrsList').innerHTML = state.decisions.map((d) => `
    <div class="card" style="cursor:default">
      <div class="card-top"><span class="card-id">${esc(d.code || d.id)}</span><span class="b ok">${esc(d.status)}</span></div>
      <div class="card-title">${esc(d.title)}</div>
      <div style="font-size:12.5px;color:var(--fg-muted)">${esc(d.decision)}</div>
    </div>
  `).join('') || '<div class="pill">Sin decisiones registradas</div>';

  document.getElementById('memsList').innerHTML = state.memories.map((m) => `
    <div class="card" style="cursor:default">
      <div class="card-top"><span class="card-id">${esc(m.id)} · ${esc(m.node_type)}</span><span class="b">${esc(m.role_id)} · ${m.importance_score}/10</span></div>
      <div class="card-title">${esc(m.title)}</div>
      <div style="font-size:12.5px;color:var(--fg-muted)">${esc(m.content_text)}</div>
    </div>
  `).join('') || '<div class="pill">Sin memorias activas</div>';
}

function renderMeetings() {
  document.getElementById('meetingsList').innerHTML = state.meetings.map((m) => `
    <div class="card" style="cursor:default">
      <div class="card-top"><span class="card-id">${esc(m.id)} · ${esc(m.type)}</span><span class="b ${m.closed_at ? 'ok' : ''}">${m.closed_at ? 'Cerrada' : 'Abierta'}</span></div>
      <div class="card-title">${esc(m.title)}</div>
      <div class="badges">${(m.participants || []).map((p) => `<span class="b">${esc(p)}</span>`).join('')}</div>
      ${m.resolution ? `<div style="margin-top:6px;font-size:12px;color:var(--fg-muted)">Acuerdo: ${esc(m.resolution)}</div>` : ''}
    </div>
  `).join('') || '<div class="pill">Sin reuniones aún</div>';
}

function renderChat() {
  document.getElementById('chatMessages').innerHTML = state.messages.map((m) => `
    <div class="card" style="cursor:default">
      <div class="card-id">${esc(m.avatar)} ${esc(m.sender_name)} ${m.ai_model ? `· ${esc(m.ai_model)}` : ''}</div>
      <pre class="md" style="margin-top:6px;max-height:240px">${esc(m.text)}</pre>
    </div>
  `).join('') || '<div class="pill">Envía una instrucción al Director o consulta a un rol</div>';
}

async function refreshAll() {
  try {
    const [ov, sp, rls, stds, decs, mems, meets, chat, projs, signoff, localAi] = await Promise.all([
      api('/api/overview'),
      api('/api/sprint/status'),
      api('/api/roles'),
      api('/api/standards'),
      api('/api/decisions?limit=20'),
      api('/api/memories?limit=30'),
      api('/api/meetings?limit=15'),
      api('/api/chat?limit=20'),
      api('/api/projects'),
      api('/api/settings/human-signoff'),
      api('/api/local-ai/detect'),
    ]);
    state.overview = ov;
    state.sprint = sp;
    state.roles = rls.roles || [];
    state.standards = stds.standards || [];
    state.decisions = decs.decisions || [];
    state.memories = mems.memories || [];
    state.meetings = meets.meetings || [];
    state.messages = chat.messages || [];
    state.projects = projs.projects || [];
    state.humanSignoff = Boolean(signoff.enabled);

    document.getElementById('localAiPill').textContent = localAi.available
      ? `🦙 Ollama: ${localAi.models.length} modelo(s)`
      : '🦙 IA Local: offline';

    const ps = document.getElementById('projectSelect');
    ps.innerHTML = state.projects.map((p) => `<option value="${esc(p.id)}" ${p.active ? 'selected' : ''}>📁 ${esc(p.name)}</option>`).join('');

    for (const selId of ['filterRole', 'stdRoleFilter', 'askRoleSelect']) {
      const sel = document.getElementById(selId);
      const cur = sel.value;
      const prefix = selId === 'askRoleSelect' ? '' : '<option value="">Todos los roles</option>';
      sel.innerHTML = prefix + state.roles.map((r) => `<option value="${esc(r.id)}">${esc(r.name)} (${esc(r.id)})</option>`).join('');
      if (cur) sel.value = cur;
    }

    renderSprint();
    renderBoard();
    renderTeam();
    renderStandards();
    renderKnowledge();
    renderMeetings();
    renderChat();
  } catch (e) {
    toast(`Error cargando datos: ${e.message}`);
  }
}

// Event Listeners
document.getElementById('themeSelect').onchange = (e) => applyTheme(e.target.value);
document.getElementById('filterSearch').oninput = renderBoard;
document.getElementById('filterRole').onchange = renderBoard;
document.getElementById('filterPrio').onchange = renderBoard;
document.getElementById('stdSearch').oninput = renderStandards;
document.getElementById('stdRoleFilter').onchange = renderStandards;

document.getElementById('projectSelect').onchange = async (e) => {
  await api(`/api/projects/${encodeURIComponent(e.target.value)}/switch`, { method: 'POST', body: '{}' });
  toast('Proyecto cambiado');
  refreshAll();
};

document.getElementById('signoffBtn').onclick = async () => {
  const res = await api('/api/settings/human-signoff', { method: 'POST', body: JSON.stringify({ enabled: !state.humanSignoff }) });
  state.humanSignoff = res.enabled;
  renderSprint();
  toast(`Firma humana ${res.enabled ? 'activada' : 'desactivada'}`);
};

document.getElementById('syncBitacoraBtn').onclick = async () => {
  try {
    const res = await api('/api/graph/sync', { method: 'POST', body: '{}' });
    toast(`Bitácora sincronizada: ${res.written} notas escritas`);
  } catch (e) { toast(e.message); }
};

document.getElementById('openNewTaskBtn').onclick = () => {
  const roleOpts = state.roles.map((r) => `<option value="${esc(r.id)}">${esc(r.name)}</option>`).join('');
  openModal('Nueva Historia de Usuario', `
    <div class="form-row"><label>Título</label><input id="ntTitle" placeholder="Ej: Implementar autenticación OAuth" /></div>
    <div class="form-grid">
      <div class="form-row"><label>Rol asignado</label><select id="ntRole">${roleOpts}</select></div>
      <div class="form-row"><label>Prioridad</label><select id="ntPrio"><option value="media">Media</option><option value="alta">Alta</option><option value="critica">Crítica</option><option value="baja">Baja</option></select></div>
    </div>
    <div class="form-grid">
      <div class="form-row"><label>Story Points (Fibonacci)</label><select id="ntPts"><option>1</option><option selected>2</option><option>3</option><option>5</option><option>8</option><option>13</option></select></div>
      <div class="form-row"><label>Dependencias (IDs separados por coma)</label><input id="ntDeps" placeholder="Ej: US-001" /></div>
    </div>
    <div class="form-row"><label>Historia de Usuario</label><textarea id="ntStory" rows="2" placeholder="Como [rol], quiero [acción], para [beneficio]"></textarea></div>
    <div class="form-row"><label>Definition of Done</label><textarea id="ntDod" rows="2">Criterios verificados y pruebas en verde.</textarea></div>
    <button id="saveNewTask" class="btn-primary">Crear Historia</button>
  `);
  document.getElementById('saveNewTask').onclick = async () => {
    try {
      const deps = document.getElementById('ntDeps').value.split(',').map((s) => s.trim()).filter(Boolean);
      await api('/api/tasks', {
        method: 'POST',
        body: JSON.stringify({
          title: document.getElementById('ntTitle').value,
          assigned_to: document.getElementById('ntRole').value,
          priority: document.getElementById('ntPrio').value,
          story_points: Number(document.getElementById('ntPts').value),
          depends_on: deps,
          user_story: document.getElementById('ntStory').value,
          dod: document.getElementById('ntDod').value,
          client: 'web',
        }),
      });
      closeModal();
      toast('Historia creada');
      refreshAll();
    } catch (e) { toast(e.message); }
  };
};

document.getElementById('openAdrBtn').onclick = () => {
  openModal('Registrar Decisión de Arquitectura (ADR)', `
    <div class="form-row"><label>Título</label><input id="adrT" /></div>
    <div class="form-row"><label>Contexto</label><textarea id="adrC" rows="2"></textarea></div>
    <div class="form-row"><label>Decisión</label><textarea id="adrD" rows="2"></textarea></div>
    <div class="form-row"><label>Consecuencias</label><textarea id="adrK" rows="2"></textarea></div>
    <button id="saveAdr" class="btn-primary">Guardar ADR</button>
  `);
  document.getElementById('saveAdr').onclick = async () => {
    try {
      await api('/api/decisions', { method: 'POST', body: JSON.stringify({ title: document.getElementById('adrT').value, context: document.getElementById('adrC').value, decision: document.getElementById('adrD').value, consequences: document.getElementById('adrK').value }) });
      closeModal(); toast('ADR registrado'); refreshAll();
    } catch (e) { toast(e.message); }
  };
};

document.getElementById('openMemBtn').onclick = () => {
  openModal('Guardar Memoria Nodular', `
    <div class="form-row"><label>Título</label><input id="memT" /></div>
    <div class="form-row"><label>Contenido</label><textarea id="memC" rows="3"></textarea></div>
    <div class="form-grid">
      <div class="form-row"><label>Tipo</label><select id="memType"><option value="learning">learning</option><option value="decision">decision</option><option value="progress">progress</option><option value="domain">domain</option></select></div>
      <div class="form-row"><label>Importancia (1-10)</label><input id="memImp" type="number" value="7" min="1" max="10" /></div>
    </div>
    <button id="saveMem" class="btn-primary">Guardar Memoria</button>
  `);
  document.getElementById('saveMem').onclick = async () => {
    try {
      await api('/api/memories', { method: 'POST', body: JSON.stringify({ title: document.getElementById('memT').value, content: document.getElementById('memC').value, node_type: document.getElementById('memType').value, importance: Number(document.getElementById('memImp').value) }) });
      closeModal(); toast('Memoria guardada'); refreshAll();
    } catch (e) { toast(e.message); }
  };
};

document.getElementById('createMeetBtn').onclick = async () => {
  try {
    const participants = document.getElementById('meetParts').value.split(',').map((s) => s.trim()).filter(Boolean);
    await api('/api/meetings', { method: 'POST', body: JSON.stringify({ title: document.getElementById('meetTitle').value, meeting_type: document.getElementById('meetType').value, participants }) });
    document.getElementById('meetTitle').value = '';
    toast('Reunión abierta');
    refreshAll();
  } catch (e) { toast(e.message); }
};

document.getElementById('sendDirBtn').onclick = async () => {
  const instruction = document.getElementById('dirPrompt').value.trim();
  if (!instruction) return;
  try {
    toast('Consultando al Director...');
    await api('/api/director', { method: 'POST', body: JSON.stringify({ instruction }) });
    document.getElementById('dirPrompt').value = '';
    refreshAll();
  } catch (e) { toast(e.message); }
};

document.getElementById('sendAskBtn').onclick = async () => {
  const message = document.getElementById('askPrompt').value.trim();
  if (!message) return;
  try {
    toast('Consultando al especialista...');
    await api('/api/chat', { method: 'POST', body: JSON.stringify({ role_id: document.getElementById('askRoleSelect').value, message }) });
    document.getElementById('askPrompt').value = '';
    refreshAll();
  } catch (e) { toast(e.message); }
};

// Ctrl+K Command Palette
function openCmdK() {
  openModal('⌘ Paleta de Comandos y Búsqueda Global', `
    <input id="cmdkInput" placeholder="Buscar historias, estándares ISO o cambiar vista..." style="width:100%;margin-bottom:10px" />
    <div id="cmdkRes"></div>
  `);
  const inp = document.getElementById('cmdkInput');
  const res = document.getElementById('cmdkRes');
  inp.focus();
  const render = () => {
    const q = inp.value.trim().toLowerCase();
    const hits = [
      ...(state.overview?.tasks || []).filter((t) => !q || `${t.id} ${t.title}`.toLowerCase().includes(q)).slice(0, 6).map((t) => ({ label: `📋 ${t.id} — ${t.title}`, act: () => openTaskDetail(t.id) })),
      ...state.standards.filter((s) => !q || `${s.id} ${s.title}`.toLowerCase().includes(q)).slice(0, 5).map((s) => ({ label: `📚 ${s.id} — ${s.title}`, act: () => { closeModal(); switchTab('standards'); loadStandard(s.id); } })),
    ];
    res.innerHTML = hits.map((h, i) => `<div class="card" data-k="${i}">${esc(h.label)}</div>`).join('') || '<div class="pill">Sin resultados</div>';
    res.querySelectorAll('[data-k]').forEach((el) => (el.onclick = hits[Number(el.dataset.k)].act));
  };
  inp.oninput = render;
  render();
}
document.getElementById('cmdkBtn').onclick = openCmdK;
window.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openCmdK(); }
  if (e.key === 'Escape') closeModal();
});

// Live SSE
const es = new EventSource('/api/events/stream');
const pill = document.getElementById('ssePill');
es.addEventListener('connected', () => { pill.innerHTML = '<span class="dot"></span>SSE En Vivo'; pill.classList.add('live'); });
for (const ev of ['task_created','task_claimed','task_status_changed','task_handoff','task_submitted','task_reviewed','plan_submitted','plan_reviewed','leases_updated','decision_recorded','memory_saved','chat_message','sprint_started','project_switched','settings_updated']) {
  es.addEventListener(ev, refreshAll);
}

applyTheme(state.theme);
refreshAll();
