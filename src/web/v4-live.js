/**
 * AgileForge v4 Live Overlay:
 * 1) Conecta a /api/events/stream (SSE) para refrescar la UI v3 al instante cuando un agente MCP opera.
 * 2) Añade el botón "📚 Estándares ISO (11)" en la barra principal con visor interactivo bajo demanda.
 */
const token = document.querySelector('meta[name="agileforge-token"]')?.content || '';
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// 1. Live SSE auto-refresh
let refreshTimer = null;
const es = new EventSource('/api/events/stream');
const scheduleRefresh = () => {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => {
    if (typeof window.loadState === 'function') window.loadState();
  }, 250);
};
for (const ev of ['task_created', 'task_claimed', 'task_status_changed', 'task_handoff', 'task_submitted', 'task_reviewed', 'plan_submitted', 'plan_reviewed', 'leases_updated', 'decision_recorded', 'memory_saved', 'meeting_started', 'meeting_turn', 'meeting_closed', 'sprint_started', 'project_switched']) {
  es.addEventListener(ev, scheduleRefresh);
}

// 2. Botón + Modal de Estándares ISO (11) + Píldora SSE En Vivo
window.addEventListener('DOMContentLoaded', () => {
  const teamBtn = document.getElementById('tab-btn-team');
  if (!teamBtn || !teamBtn.parentElement) return;

  const stdBtn = document.createElement('button');
  stdBtn.id = 'tab-btn-standards-v4';
  stdBtn.className = 'px-3.5 py-1.5 rounded-xl font-bold flex items-center gap-2 transition tab-inactive';
  stdBtn.innerHTML = '<span>📚</span><span>Estándares ISO</span><span class="text-[10px] px-1.5 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300">11</span>';
  teamBtn.parentElement.appendChild(stdBtn);

  const sseBadge = document.createElement('span');
  sseBadge.className = 'px-2.5 py-1 rounded-full text-[11px] font-semibold border border-emerald-500/40 bg-emerald-500/10 text-emerald-300 flex items-center gap-1.5';
  sseBadge.innerHTML = '<span style="width:7px;height:7px;border-radius:50%;background:#22c55e;display:inline-block"></span>v4 SSE';
  teamBtn.parentElement.appendChild(sseBadge);

  const modal = document.createElement('div');
  modal.id = 'v4-standards-modal';
  modal.style.cssText = 'position:fixed;inset:0;z-index:90;background:rgba(2,6,23,.78);backdrop-filter:blur(6px);display:none;align-items:center;justify-content:center;padding:16px;';
  modal.innerHTML = `
    <div style="background:#0f172a;color:#f1f5f9;border:1px solid rgba(255,255,255,.12);border-radius:16px;width:min(1040px,100%);max-height:88vh;display:flex;flex-direction:column;overflow:hidden;">
      <div style="display:flex;align-items:center;justify-content:space-between;padding:14px 18px;border-bottom:1px solid rgba(255,255,255,.08);">
        <strong>📚 Catálogo de Estándares ISO y Marcos de Trabajo (Bajo Demanda)</strong>
        <div style="display:flex;gap:8px;align-items:center;">
          <input id="v4-std-q" placeholder="Buscar ISO, COBIT, ITIL, OWASP, WCAG..." style="background:#1e293b;color:#f1f5f9;border:1px solid #334155;border-radius:8px;padding:6px 10px;font-size:12px;width:240px;" />
          <button id="v4-std-close" style="background:#1e293b;color:#f1f5f9;border:1px solid #334155;border-radius:8px;padding:6px 10px;cursor:pointer;">✕</button>
        </div>
      </div>
      <div style="display:grid;grid-template-columns:340px 1fr;gap:0;flex:1;min-height:0;">
        <div id="v4-std-list" style="overflow-y:auto;border-right:1px solid rgba(255,255,255,.08);padding:12px;"></div>
        <pre id="v4-std-body" style="margin:0;padding:16px;overflow-y:auto;white-space:pre-wrap;font-size:12.5px;line-height:1.55;font-family:ui-monospace,Consolas,monospace;color:#e2e8f0;">Selecciona un estándar para ver controles, antipatrones y checklist DoD.</pre>
      </div>
    </div>`;
  document.body.appendChild(modal);

  let standards = [];
  const renderList = () => {
    const q = document.getElementById('v4-std-q').value.trim().toLowerCase();
    const list = standards.filter((s) => !q || `${s.id} ${s.title} ${(s.frameworks || []).join(' ')} ${(s.roles || []).join(' ')}`.toLowerCase().includes(q));
    const el = document.getElementById('v4-std-list');
    el.innerHTML = list.map((s) => `
      <div data-sid="${esc(s.id)}" style="padding:10px;border:1px solid rgba(255,255,255,.08);border-radius:10px;margin-bottom:8px;cursor:pointer;background:rgba(30,41,59,.6);">
        <div style="font-size:11px;color:#818cf8;font-weight:700;">${esc(s.id)}</div>
        <div style="font-size:13px;font-weight:600;margin:3px 0;">${esc(s.title)}</div>
        <div style="font-size:11px;color:#94a3b8;">${esc((s.roles || []).join(', '))}</div>
      </div>`).join('');
    el.querySelectorAll('[data-sid]').forEach((item) => {
      item.onclick = async () => {
        const r = await fetch(`/api/standards/${encodeURIComponent(item.dataset.sid)}`, { headers: { 'X-AgileForge-Token': token } });
        if (r.ok) {
          const j = await r.json();
          document.getElementById('v4-std-body').textContent = j.standard.content;
        }
      };
    });
  };

  stdBtn.onclick = async () => {
    modal.style.display = 'flex';
    if (!standards.length) {
      const r = await fetch('/api/standards', { headers: { 'X-AgileForge-Token': token } });
      if (r.ok) standards = (await r.json()).standards || [];
    }
    renderList();
  };
  document.getElementById('v4-std-q').oninput = renderList;
  document.getElementById('v4-std-close').onclick = () => (modal.style.display = 'none');
  modal.onclick = (e) => { if (e.target === modal) modal.style.display = 'none'; };
});
