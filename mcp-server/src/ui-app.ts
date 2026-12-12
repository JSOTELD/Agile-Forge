/**
 * Recursos MCP App: vistas HTML autocontenidas del tablero (ui://agileforge/board),
 * de una historia con su checklist DoD, spec, presupuesto y traza (ui://agileforge/card/{id})
 * y del acta de una reunión (ui://agileforge/meeting/{id}). Todo dato del panel pasa por esc().
 */
import { McpServer, ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ReadClient } from './client.js';

function esc(s: unknown): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderBoardHtml(overview: any, leasesData: any): string {
  const project = overview?.project?.name || 'AgileForge';
  const sprint = overview?.sprint?.name || 'Sprint activo';
  const tasks: any[] = Array.isArray(overview?.tasks) ? overview.tasks : [];
  const leases: any[] = Array.isArray(leasesData?.leases) ? leasesData.leases : [];
  const cols = [
    { key: 'backlog', label: 'Backlog' },
    { key: 'en_progreso', label: 'En Progreso' },
    { key: 'revision', label: 'Revisión' },
    { key: 'completada', label: 'Completada' },
  ];

  const columnsHtml = cols.map((col) => {
    const items = tasks.filter((t) => t.status === col.key);
    const cards = items.map((t) => {
      const badges: string[] = [`<span class="b p-${esc(t.priority)}">${esc(t.priority)}</span>`, `<span class="b">${esc(t.story_points)} pts</span>`];
      if (t.locked_by) badges.push(`<span class="b lock">🔒 ${esc(t.locked_by)}</span>`);
      if (t.has_handoff) badges.push(`<span class="b">🤝 handoff</span>`);
      if (t.plan_status) badges.push(`<span class="b">📋 ${esc(t.plan_status)}</span>`);
      if (Array.isArray(t.depends_on) && t.depends_on.length) badges.push(`<span class="b">⛓ ${esc(t.depends_on.join(','))}</span>`);
      return `<article class="card" data-role="${esc(t.assigned_to)}" data-q="${esc(`${t.id} ${t.title} ${t.assigned_to}`.toLowerCase())}">
        <div class="cid">${esc(t.id)} · ${esc(t.assigned_to)}</div>
        <div class="ctitle">${esc(t.title)}</div>
        <div class="badges">${badges.join('')}</div>
      </article>`;
    }).join('') || '<div class="empty">Sin historias</div>';
    return `<section class="col"><header>${esc(col.label)} <span>${items.length}</span></header>${cards}</section>`;
  }).join('');

  const leasesHtml = leases.length
    ? `<section class="leases"><strong>Reservas activas (${leases.length}):</strong> ${leases.map((l) => `<code>${esc(l.file_path)}</code> (${esc(l.task_id)}/${esc(l.role_key)})`).join(' · ')}</section>`
    : '';

  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${esc(project)} — AgileForge MCP App</title>
<style>
  :root{--bg:#0f172a;--card:#1e293b;--fg:#e2e8f0;--mut:#94a3b8;--bd:#334155;--ac:#38bdf8}
  @media(prefers-color-scheme:light){:root{--bg:#f8fafc;--card:#fff;--fg:#0f172a;--mut:#475569;--bd:#cbd5e1;--ac:#0284c7}}
  *{box-sizing:border-box}body{margin:0;padding:14px;font:13px/1.4 system-ui,-apple-system,sans-serif;background:var(--bg);color:var(--fg)}
  .top{display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap;margin-bottom:12px}
  h1{margin:0;font-size:15px} .sub{color:var(--mut);font-size:12px}
  input{background:var(--card);color:var(--fg);border:1px solid var(--bd);border-radius:6px;padding:6px 10px;min-width:200px}
  .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:10px}
  .col{background:color-mix(in srgb,var(--card) 65%,transparent);border:1px solid var(--bd);border-radius:8px;padding:8px}
  .col header{display:flex;justify-content:space-between;font-weight:600;margin-bottom:8px;font-size:12px;text-transform:uppercase;color:var(--mut)}
  .card{background:var(--card);border:1px solid var(--bd);border-radius:6px;padding:8px;margin-bottom:8px}
  .cid{font-size: 12px;color:var(--ac);font-weight:600}.ctitle{margin:3px 0 6px;font-weight:500}
  .badges{display:flex;flex-wrap:wrap;gap:4px}.b{font-size:12px;padding:2px 6px;border-radius:999px;border:1px solid var(--bd);color:var(--mut)}
  .p-critica{border-color:#ef4444;color:#ef4444}.p-alta{border-color:#f59e0b;color:#f59e0b}.lock{border-color:#a855f7;color:#c084fc}
  .empty{color:var(--mut);font-size:12px;padding:8px 2px}.leases{margin-top:10px;padding:8px;border:1px solid var(--bd);border-radius:6px;font-size:12px;color:var(--mut)}
</style>
</head>
<body>
  <div class="top">
    <div><h1>${esc(project)}</h1><div class="sub">${esc(sprint)} · ${tasks.length} historias</div></div>
    <input id="q" type="search" placeholder="Filtrar por ID, título o rol..." />
  </div>
  <main class="grid">${columnsHtml}</main>
  ${leasesHtml}
  <script>
    const q = document.getElementById('q');
    q.addEventListener('input', () => {
      const v = q.value.trim().toLowerCase();
      document.querySelectorAll('.card').forEach((c) => {
        c.style.display = !v || (c.dataset.q || '').includes(v) ? '' : 'none';
      });
    });
  </script>
</body>
</html>`;
}

export function registerUiAppResource(server: McpServer, c: ReadClient): void {
  server.resource(
    'board-ui',
    'ui://agileforge/board',
    { mimeType: 'text/html;profile=mcp-app', description: 'Vista interactiva del tablero Kanban de AgileForge (MCP App)' },
    async (uri) => {
      const [overview, leases] = await Promise.all([
        c.get('overview'),
        c.get('leases').catch(() => ({ leases: [] })),
      ]);
      return {
        contents: [{
          uri: uri.href,
          mimeType: 'text/html;profile=mcp-app',
          text: renderBoardHtml(overview, leases),
        }],
      };
    }
  );
  registerUiDetailResources(server, c);
}

const APP_MIME = 'text/html;profile=mcp-app';
const enc = encodeURIComponent;

const VIEW_CSS = `:root{--bg:#0f172a;--card:#1e293b;--fg:#e2e8f0;--mut:#94a3b8;--bd:#334155;--ac:#38bdf8;--ok:#22c55e;--warn:#f59e0b;--bad:#ef4444}
  @media(prefers-color-scheme:light){:root{--bg:#f8fafc;--card:#fff;--fg:#0f172a;--mut:#475569;--bd:#cbd5e1;--ac:#0284c7;--ok:#15803d;--warn:#b45309;--bad:#b91c1c}}
  *{box-sizing:border-box}body{margin:0;padding:14px;font:14px/1.5 system-ui,-apple-system,sans-serif;background:var(--bg);color:var(--fg)}
  h1{margin:0 0 4px;font-size:16px}h2{font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:var(--mut);margin:16px 0 8px}
  .sub{color:var(--mut);font-size:12px}.box{background:var(--card);border:1px solid var(--bd);border-radius:8px;padding:10px 12px}
  .b{display:inline-block;font-size:12px;padding:2px 8px;border-radius:999px;border:1px solid var(--bd);color:var(--mut);margin:0 4px 4px 0}
  .ok{color:var(--ok);border-color:var(--ok)}.warn{color:var(--warn);border-color:var(--warn)}.bad{color:var(--bad);border-color:var(--bad)}
  ul.check{list-style:none;margin:0;padding:0}ul.check li{display:flex;gap:8px;align-items:flex-start;padding:4px 0;border-bottom:1px solid var(--bd)}
  ul.check li:last-child{border-bottom:0}.mark{width:18px;flex:none;text-align:center;font-weight:700}
  .bar{height:8px;border-radius:999px;background:var(--bd);overflow:hidden}.bar>span{display:block;height:100%;background:var(--ac)}
  table{width:100%;border-collapse:collapse;font-size:13px}td,th{text-align:left;padding:4px 6px;border-bottom:1px solid var(--bd)}
  .turn{margin-bottom:8px}.who{font-weight:600;color:var(--ac)}.empty{color:var(--mut);font-size:13px}
  pre{white-space:pre-wrap;margin:0;font:inherit}.vh{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}`;

function page(title: string, body: string): string {
  return `<!doctype html><html lang="es"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${esc(title)}</title><style>${VIEW_CSS}</style></head><body>${body}</body></html>`;
}

/** Líneas de la DoD como checklist: "- [x] algo", "* algo" o "1. algo". */
export function parseDod(dod: unknown): Array<{ text: string; done: boolean }> {
  return String(dod ?? '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l !== '')
    .map((l) => {
      const m = /^(?:[-*+]|\d+[.)])?\s*(\[( |x|X)\])?\s*(.*)$/.exec(l);
      const text = (m?.[3] ?? l).trim();
      return { text, done: !!m?.[2] && m[2].toLowerCase() === 'x' };
    })
    .filter((i) => i.text !== '');
}

function budgetHtml(budget: any): string {
  const t = budget?.task;
  if (!t || !(Number(t.budget_usd) > 0)) {
    return `<div class="empty">Sin presupuesto (gastado ${esc(Number(t?.spent_usd ?? 0).toFixed(4))} USD). Fíjalo con set_task_budget.</div>`;
  }
  const pct = Math.min(100, Math.round(Number(t.ratio || 0) * 100));
  const cls = t.state === 'exceeded' ? 'bad' : t.state === 'warning' ? 'warn' : 'ok';
  return `<div class="sub"><span class="b ${cls}">${esc(t.state)}</span> ${esc(Number(t.spent_usd).toFixed(4))} de ${esc(Number(t.budget_usd).toFixed(2))} USD (${pct} %)</div>
    <div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="Presupuesto consumido"><span style="width:${pct}%"></span></div>`;
}

export function renderCardHtml(task: any, trace: any): string {
  const dod = parseDod(task?.dod);
  const done = task?.status === 'completada';
  const evidence = task?.review_evidence;
  const dodHtml = dod.length
    ? `<ul class="check">${dod.map((i) => {
        const ok = i.done || done;
        return `<li><span class="mark ${ok ? 'ok' : ''}" aria-hidden="true">${ok ? '✓' : '○'}</span><span>${esc(i.text)}</span><span class="vh">${ok ? ' (cumplido)' : ' (pendiente)'}</span></li>`;
      }).join('')}</ul>`
    : '<div class="empty">La historia no tiene DoD. Añádela antes de pasar a revisión.</div>';
  const spec = task?.spec;
  const drift = task?.spec_drift;
  const specHtml = spec
    ? `<div class="sub">v${esc(spec.version)} · hash ${esc(String(spec.hash || '').slice(0, 12))} ${drift ? `<span class="b ${drift.ok ? 'ok' : 'bad'}">${drift.ok ? 'sin deriva' : `${esc(drift.errors)} problemas`}</span>` : ''}</div>
       <pre>${esc(spec.requirements)}</pre>
       ${Array.isArray(spec.tasks) && spec.tasks.length ? `<ul class="check">${spec.tasks.map((t: any) => `<li><span class="mark ${t.done ? 'ok' : ''}" aria-hidden="true">${t.done ? '✓' : '○'}</span><span>${esc(t.title)}</span></li>`).join('')}</ul>` : ''}
       ${drift && Array.isArray(drift.issues) && drift.issues.length ? `<ul>${drift.issues.map((i: any) => `<li class="${i.severity === 'error' ? 'bad' : 'warn'}">${esc(i.message)}</li>`).join('')}</ul>` : ''}`
    : '<div class="empty">Sin spec. Defínela con set_task_spec para detectar deriva frente al plan y los ADR.</div>';
  const sum = trace?.summary;
  const traceHtml = sum && Number(sum.spans) > 0
    ? `<div class="sub">${esc(sum.spans)} spans · ${esc(sum.errors)} errores · ${esc(sum.wall_ms)} ms · ${esc(sum.input_tokens)}/${esc(sum.output_tokens)} tokens · ${esc(Number(sum.cost_usd).toFixed(4))} USD</div>
       <table><thead><tr><th scope="col">Herramienta</th><th scope="col">Llamadas</th></tr></thead><tbody>${Object.entries(sum.tools || {}).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join('')}</tbody></table>`
    : '<div class="empty">Sin traza todavía: el servidor MCP registra los spans al usar herramientas con task_id.</div>';
  const git = task?.git_meta || {};
  const gitBadges = [git.branch && `<span class="b">⎇ ${esc(git.branch)}</span>`, git.pr_url && `<span class="b ${git.pr_ready ? 'ok' : ''}">PR ${git.pr_draft ? 'borrador' : git.pr_ready ? 'lista' : ''}</span>`].filter(Boolean).join('');
  const blocked = Array.isArray(task?.blocked_by) && task.blocked_by.length ? `<span class="b bad">bloqueada por ${esc(task.blocked_by.join(', '))}</span>` : '';
  const body = `<header><h1>${esc(task?.id)} · ${esc(task?.title)}</h1>
    <div class="sub"><span class="b">${esc(task?.status)}</span><span class="b">${esc(task?.assigned_to)}</span><span class="b">${esc(task?.story_points)} pts</span>${task?.complexity ? `<span class="b">complejidad ${esc(task.complexity)}/10</span>` : ''}${blocked}${gitBadges}</div></header>
  <main>
    <h2 id="h-dod">Definition of Done ${dod.length ? `(${dod.filter((i) => i.done || done).length}/${dod.length})` : ''}</h2><section class="box" aria-labelledby="h-dod">${dodHtml}${evidence ? '<div class="sub">Evidencia de revisión registrada.</div>' : ''}</section>
    <h2 id="h-budget">Presupuesto</h2><section class="box" aria-labelledby="h-budget">${budgetHtml(task?.budget)}</section>
    <h2 id="h-spec">Spec</h2><section class="box" aria-labelledby="h-spec">${specHtml}</section>
    <h2 id="h-trace">Traza del agente</h2><section class="box" aria-labelledby="h-trace">${traceHtml}</section>
  </main>`;
  return page(`${task?.id ?? 'Historia'} — AgileForge`, body);
}

export function renderMeetingHtml(meeting: any): string {
  const turns: any[] = Array.isArray(meeting?.turns) ? meeting.turns : [];
  const items: any[] = Array.isArray(meeting?.action_items) ? meeting.action_items : [];
  const body = `<header><h1>${esc(meeting?.title || meeting?.topic || 'Reunión')}</h1>
    <div class="sub"><span class="b">${esc(meeting?.type)}</span>${esc(meeting?.created_at)} · ${turns.length} intervenciones</div></header>
  <main>
    ${meeting?.summary ? `<h2>Resumen</h2><section class="box"><pre>${esc(meeting.summary)}</pre></section>` : ''}
    ${meeting?.resolution ? `<h2>Resolución</h2><section class="box"><pre>${esc(meeting.resolution)}</pre></section>` : ''}
    <h2>Acuerdos (${items.length})</h2><section class="box">${items.length ? `<ul class="check">${items.map((i) => `<li><span class="mark" aria-hidden="true">→</span><span>${esc(typeof i === 'string' ? i : i?.title ?? i?.text ?? JSON.stringify(i))}${i && typeof i === 'object' && i.assigned_to ? ` <span class="b">${esc(i.assigned_to)}</span>` : ''}</span></li>`).join('')}</ul>` : '<div class="empty">Sin acuerdos registrados. Ciérrala con close_meeting para generarlos.</div>'}</section>
    <h2>Transcripción</h2><section class="box">${turns.length ? turns.map((t) => `<div class="turn"><span class="who">${esc(t.name || t.role_id)}</span> <span class="sub">${esc(t.timestamp || '')}</span><pre>${esc(t.statement)}</pre></div>`).join('') : '<div class="empty">La reunión aún no tiene intervenciones.</div>'}</section>
  </main>`;
  return page(`${meeting?.title ?? 'Reunión'} — AgileForge`, body);
}

export function registerUiDetailResources(server: McpServer, c: ReadClient): void {
  server.resource(
    'card-ui',
    new ResourceTemplate('ui://agileforge/card/{id}', {
      list: async () => {
        const res: any = await c.get('tasks', { compact: 1 });
        const tasks: any[] = Array.isArray(res?.tasks) ? res.tasks : [];
        return { resources: tasks.slice(0, 50).map((t) => ({ uri: `ui://agileforge/card/${enc(String(t.id))}`, name: `Ficha ${t.id}: ${t.title}`, mimeType: APP_MIME })) };
      },
    }),
    { mimeType: APP_MIME, description: 'Ficha de una historia: checklist DoD, spec y deriva, presupuesto y traza del agente (MCP App)' },
    async (uri, v) => {
      const id = enc(String(v.id));
      const [task, trace] = await Promise.all([c.get(`tasks/${id}`), c.get(`tasks/${id}/trace`).catch(() => null)]);
      return { contents: [{ uri: uri.href, mimeType: APP_MIME, text: renderCardHtml(task, trace) }] };
    }
  );
  server.resource(
    'meeting-ui',
    new ResourceTemplate('ui://agileforge/meeting/{id}', {
      list: async () => {
        const res: any = await c.get('meetings', { compact: 1, limit: 20 });
        const list: any[] = Array.isArray(res?.meetings) ? res.meetings : [];
        return { resources: list.map((m) => ({ uri: `ui://agileforge/meeting/${enc(String(m.id))}`, name: `Acta: ${m.title || m.topic || m.id}`, mimeType: APP_MIME })) };
      },
    }),
    { mimeType: APP_MIME, description: 'Acta de una reunión: resumen, resolución, acuerdos y transcripción (MCP App)' },
    async (uri, v) => {
      const res: any = await c.get(`meetings/${enc(String(v.id))}`);
      return { contents: [{ uri: uri.href, mimeType: APP_MIME, text: renderMeetingHtml(res?.meeting ?? res) }] };
    }
  );
}
