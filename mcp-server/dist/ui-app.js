/**
 * Recursos MCP App: vistas HTML autocontenidas del tablero (ui://agileforge/board),
 * de una historia con su checklist DoD, spec, presupuesto y traza (ui://agileforge/card/{id}),
 * la vista de get_task que pinta su resultado (ui://agileforge/card)
 * y del acta de una reunión (ui://agileforge/meeting/{id}). Todo dato del panel pasa por esc().
 */
import { ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js';
function esc(s) {
    return String(s ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}
export function renderBoardHtml(overview, leasesData) {
    const project = overview?.project?.name || 'AgileForge';
    const sprint = overview?.sprint?.name || 'Sprint activo';
    const tasks = Array.isArray(overview?.tasks) ? overview.tasks : [];
    const leases = Array.isArray(leasesData?.leases) ? leasesData.leases : [];
    const cols = [
        { key: 'backlog', label: 'Backlog' },
        { key: 'en_progreso', label: 'En Progreso' },
        { key: 'revision', label: 'Revisión' },
        { key: 'completada', label: 'Completada' },
    ];
    const columnsHtml = cols.map((col) => {
        const items = tasks.filter((t) => t.status === col.key);
        const cards = items.map((t) => {
            const badges = [`<span class="b p-${esc(t.priority)}">${esc(t.priority)}</span>`, `<span class="b">${esc(t.story_points)} pts</span>`];
            if (t.locked_by)
                badges.push(`<span class="b lock">🔒 ${esc(t.locked_by)}</span>`);
            if (t.has_handoff)
                badges.push(`<span class="b">🤝 handoff</span>`);
            if (t.plan_status)
                badges.push(`<span class="b">📋 ${esc(t.plan_status)}</span>`);
            if (Array.isArray(t.depends_on) && t.depends_on.length)
                badges.push(`<span class="b">⛓ ${esc(t.depends_on.join(','))}</span>`);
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
    const body = `<div class="top">
    <div><h1>${esc(project)}</h1><div class="sub">${esc(sprint)} · ${tasks.length} historias</div></div>
    <div><label class="vh" for="q">Filtrar historias</label><input id="q" type="search" placeholder="Filtrar por ID, título o rol..." /></div>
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
  </script>`;
    return page(`${project} — AgileForge MCP App`, body, BOARD_CSS);
}
const BOARD_CSS = `:root{--bg:#0f172a;--card:#1e293b;--fg:#e2e8f0;--mut:#94a3b8;--bd:#334155;--ac:#38bdf8}
  @media(prefers-color-scheme:light){:root{--bg:#f8fafc;--card:#fff;--fg:#0f172a;--mut:#475569;--bd:#cbd5e1;--ac:#0284c7}}
  *{box-sizing:border-box}body{margin:0;padding:14px;font:13px/1.4 system-ui,-apple-system,sans-serif;background:var(--bg);color:var(--fg)}
  .top{display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap;margin-bottom:12px}
  h1{margin:0;font-size:15px} .sub{color:var(--mut);font-size:12px}
  input{background:var(--card);color:var(--fg);border:1px solid var(--bd);border-radius:6px;padding:6px 10px;min-width:200px;min-height:44px}
  input:focus-visible{outline:2px solid var(--ac);outline-offset:2px}
  .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:10px}
  .col{background:color-mix(in srgb,var(--card) 65%,transparent);border:1px solid var(--bd);border-radius:8px;padding:8px}
  .col header{display:flex;justify-content:space-between;font-weight:600;margin-bottom:8px;font-size:12px;text-transform:uppercase;color:var(--mut)}
  .card{background:var(--card);border:1px solid var(--bd);border-radius:6px;padding:8px;margin-bottom:8px}
  .cid{font-size: 12px;color:var(--ac);font-weight:600}.ctitle{margin:3px 0 6px;font-weight:500}
  .badges{display:flex;flex-wrap:wrap;gap:4px}.b{font-size:12px;padding:2px 6px;border-radius:999px;border:1px solid var(--bd);color:var(--mut)}
  .p-critica{border-color:#ef4444;color:#ef4444}.p-alta{border-color:#f59e0b;color:#f59e0b}.lock{border-color:#a855f7;color:#c084fc}
  .empty{color:var(--mut);font-size:12px;padding:8px 2px}.leases{margin-top:10px;padding:8px;border:1px solid var(--bd);border-radius:6px;font-size:12px;color:var(--mut)}
  .vh{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}`;
export function registerUiAppResource(server, c) {
    server.resource('board-ui', 'ui://agileforge/board', { mimeType: 'text/html;profile=mcp-app', description: 'Vista interactiva del tablero Kanban de AgileForge (MCP App)' }, async (uri) => {
        const [overview, leases] = await Promise.all([
            c.get('overview'),
            c.get('leases').catch((e) => {
                console.error(`[agileforge] board-ui: no se pudieron leer las reservas: ${e instanceof Error ? e.message : String(e)}`);
                return { leases: [] };
            }),
        ]);
        return {
            contents: [{
                    uri: uri.href,
                    mimeType: 'text/html;profile=mcp-app',
                    text: renderBoardHtml(overview, leases),
                    _meta: UI_META,
                }],
        };
    });
    registerUiDetailResources(server, c);
    registerCardViewResource(server);
}
const APP_MIME = 'text/html;profile=mcp-app';
/**
 * Metadatos MCP Apps del recurso (_meta.ui): la vista no carga nada de fuera (CSP sin dominios extra)
 * y pide al host un marco con borde. Coincide con la CSP <meta> que declara cada página.
 */
export const UI_META = { ui: { csp: { connectDomains: [], resourceDomains: [] }, prefersBorder: true } };
const enc = encodeURIComponent;
const VIEW_CSS = `:root{--bg:#0f172a;--card:#1e293b;--fg:#e2e8f0;--mut:#94a3b8;--bd:#334155;--ac:#38bdf8;--ok:#22c55e;--warn:#f59e0b;--bad:#ef4444}
  @media(prefers-color-scheme:light){:root{--bg:#f8fafc;--card:#fff;--fg:#0f172a;--mut:#475569;--bd:#cbd5e1;--ac:#0284c7;--ok:#15803d;--warn:#b45309;--bad:#b91c1c}}
  :root[data-theme=dark]{--bg:#0f172a;--card:#1e293b;--fg:#e2e8f0;--mut:#94a3b8;--bd:#334155;--ac:#38bdf8;--ok:#22c55e;--warn:#f59e0b;--bad:#ef4444}
  :root[data-theme=light]{--bg:#f8fafc;--card:#fff;--fg:#0f172a;--mut:#475569;--bd:#cbd5e1;--ac:#0284c7;--ok:#15803d;--warn:#b45309;--bad:#b91c1c}
  *{box-sizing:border-box}body{margin:0;padding:14px;font:14px/1.5 var(--font,system-ui,-apple-system,sans-serif);background:var(--bg);color:var(--fg)}
  h1{margin:0 0 4px;font-size:16px}h2{font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:var(--mut);margin:16px 0 8px}
  .sub{color:var(--mut);font-size:12px}.box{background:var(--card);border:1px solid var(--bd);border-radius:8px;padding:10px 12px}
  .b{display:inline-block;font-size:12px;padding:2px 8px;border-radius:999px;border:1px solid var(--bd);color:var(--mut);margin:0 4px 4px 0}
  .ok{color:var(--ok);border-color:var(--ok)}.warn{color:var(--warn);border-color:var(--warn)}.bad{color:var(--bad);border-color:var(--bad)}
  ul.check{list-style:none;margin:0;padding:0}ul.check li{display:flex;gap:8px;align-items:flex-start;padding:4px 0;border-bottom:1px solid var(--bd)}
  ul.check li:last-child{border-bottom:0}.mark{width:18px;flex:none;text-align:center;font-weight:700}
  .bar{height:8px;border-radius:999px;background:var(--bd);overflow:hidden}.bar>span{display:block;height:100%;background:var(--ac)}
  table{width:100%;border-collapse:collapse;font-size:13px}td,th{text-align:left;padding:4px 6px;border-bottom:1px solid var(--bd)}
  .turn{margin-bottom:8px}.who{font-weight:600;color:var(--ac)}.empty{color:var(--mut);font-size:13px}
  .toolbar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:8px}
  .btn{min-height:44px;min-width:44px;padding:8px 16px;border-radius:8px;border:1px solid var(--ac);background:transparent;color:var(--ac);font:inherit;font-weight:600;cursor:pointer;transition:background-color .15s,color .15s}
  .btn:hover{background:var(--ac);color:var(--bg)}.btn:focus-visible{outline:2px solid var(--ac);outline-offset:2px}.btn:active{transform:translateY(1px)}
  .btn:disabled{opacity:.6;cursor:progress;background:transparent;color:var(--ac)}
  @media(prefers-reduced-motion:reduce){.btn{transition:none}.btn:active{transform:none}}
  pre{white-space:pre-wrap;margin:0;font:inherit}.vh{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}`;
function page(title, body, css = VIEW_CSS) {
    return `<!doctype html><html lang="es"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'" />
<title>${esc(title)}</title><style>${css}</style></head><body>${body}</body></html>`;
}
/**
 * Líneas de la DoD como checklist: "- [x] algo", "* algo" o "1. algo".
 * Los encabezados ("## Calidad", "Criterios:") agrupan y no cuentan como ítems.
 * Autocontenida (sin referencias externas): la vista cliente la inyecta con toString().
 */
export function parseDod(dod) {
    const items = [];
    for (const raw of String(dod ?? '').split(/\r?\n/)) {
        const l = raw.trim();
        if (l === '' || /^#{1,6}(\s|$)/.test(l))
            continue;
        const m = /^([-*+]|\d+[.)])?\s*(\[( |x|X)\])?\s*(.*)$/.exec(l);
        if (!m)
            continue;
        const text = m[4].trim();
        if (text === '' || (!m[1] && !m[2] && text.endsWith(':')))
            continue;
        items.push({ text, done: !!m[3] && m[3].toLowerCase() === 'x' });
    }
    return items;
}
/**
 * Modelo de la ficha como datos: cabecera y secciones con bloques simples.
 * El servidor lo convierte en HTML escapado y la vista MCP App en DOM con textContent,
 * así las dos pintan lo mismo. Autocontenida: la vista la inyecta con toString().
 * trace: undefined = aún cargando; { error } = falló; { unavailable } = el host no la permite.
 */
export function cardModel(task, trace, parseDodFn) {
    const t = task || {};
    const done = t.status === 'completada';
    const fmt = (v, d) => Number(v ?? 0).toFixed(d);
    const msg = (text, cls = '', role = 'status') => ({ k: 'msg', text, cls, role });
    const badges = [];
    if (done)
        badges.push({ text: 'completada', cls: 'ok' });
    for (const b of [done ? null : t.status, t.assigned_to, t.story_points != null ? `${t.story_points} pts` : null, t.complexity ? `complejidad ${t.complexity}/10` : null]) {
        if (b)
            badges.push({ text: String(b), cls: '' });
    }
    if (Array.isArray(t.blocked_by) && t.blocked_by.length)
        badges.push({ text: `bloqueada por ${t.blocked_by.join(', ')}`, cls: 'bad' });
    const git = t.git_meta || {};
    if (git.branch)
        badges.push({ text: `⎇ ${git.branch}`, cls: '' });
    if (git.pr_url)
        badges.push({ text: git.pr_draft ? 'PR borrador' : git.pr_ready ? 'PR lista' : 'PR', cls: git.pr_ready ? 'ok' : '' });
    const dod = parseDodFn(t.dod);
    // La checklist muestra lo marcado en la DoD, no lo deduce del estado: una historia completada
    // con ítems sin marcar se señala aparte en lugar de pintarlos como cumplidos.
    const okCount = dod.filter((i) => i.done).length;
    const dodBlocks = dod.length
        ? [{ k: 'check', items: dod.map((i) => ({ text: i.text, ok: i.done })) }]
        : [msg('La historia no tiene DoD. Añádela antes de pasar a revisión.')];
    if (done && dod.length && okCount < dod.length) {
        dodBlocks.push({ k: 'line', text: `Completada con ${dod.length - okCount} ítems de la DoD sin marcar en el texto.`, cls: 'warn' });
    }
    if (t.review_evidence)
        dodBlocks.push({ k: 'line', text: 'Evidencia de revisión registrada.', cls: '' });
    const bt = t.budget && t.budget.task;
    let budgetBlocks;
    if (bt && Number(bt.budget_usd) > 0) {
        const pct = Math.min(100, Math.round(Number(bt.ratio || 0) * 100));
        const cls = bt.state === 'exceeded' ? 'bad' : bt.state === 'warning' ? 'warn' : 'ok';
        budgetBlocks = [
            { k: 'line', text: `${bt.state}: ${fmt(bt.spent_usd, 4)} de ${fmt(bt.budget_usd, 2)} USD (${pct} %)`, cls },
            { k: 'bar', pct, label: 'Presupuesto consumido' },
        ];
    }
    else {
        budgetBlocks = [msg(`Sin presupuesto (gastado ${fmt(bt && bt.spent_usd, 4)} USD). Fíjalo con set_task_budget.`)];
    }
    const spec = t.spec;
    const drift = t.spec_drift;
    let specBlocks;
    if (spec) {
        const state = drift ? (drift.ok ? 'sin deriva' : `${drift.errors} problemas de deriva`) : 'deriva sin comprobar';
        specBlocks = [{ k: 'line', text: `v${spec.version} · hash ${String(spec.hash || '').slice(0, 12)} · ${state}`, cls: drift && !drift.ok ? 'bad' : '' }];
        if (spec.requirements)
            specBlocks.push({ k: 'pre', text: String(spec.requirements) });
        if (Array.isArray(spec.tasks) && spec.tasks.length)
            specBlocks.push({ k: 'check', items: spec.tasks.map((s) => ({ text: String(s.title), ok: !!s.done })) });
        if (drift && Array.isArray(drift.issues) && drift.issues.length) {
            specBlocks.push({ k: 'list', items: drift.issues.map((i) => ({ text: String(i.message), cls: i.severity === 'error' ? 'bad' : 'warn' })) });
        }
    }
    else {
        specBlocks = [msg('Sin spec. Defínela con set_task_spec para detectar deriva frente al plan y los ADR.')];
    }
    let traceBlocks;
    const sum = trace && trace.summary;
    if (trace === undefined) {
        traceBlocks = [msg('Cargando la traza…')];
    }
    else if (trace && trace.error) {
        traceBlocks = [msg(`No se pudo leer la traza: ${trace.error}. Reabre la ficha para reintentar.`, 'bad', 'alert')];
    }
    else if (trace && trace.unavailable) {
        traceBlocks = [msg('Este host no deja a la vista consultar la traza. Pide get_task_trace en el chat.')];
    }
    else if (sum && Number(sum.spans) > 0) {
        const rows = Object.entries(sum.tools || {}).map(([name, v]) => (v && typeof v === 'object'
            ? [name, String(v.calls ?? 0), String(v.errors ?? 0), String(v.total_ms ?? 0)]
            : [name, String(v ?? 0), '—', '—']));
        traceBlocks = [{ k: 'line', text: `${sum.spans} spans · ${sum.errors ?? 0} errores · ${sum.wall_ms ?? 0} ms · ${sum.input_tokens ?? 0}/${sum.output_tokens ?? 0} tokens · ${fmt(sum.cost_usd, 4)} USD`, cls: Number(sum.errors) > 0 ? 'warn' : '' }];
        if (rows.length)
            traceBlocks.push({ k: 'table', head: ['Herramienta', 'Llamadas', 'Errores', 'ms'], rows });
    }
    else {
        traceBlocks = [msg('Sin traza todavía: el servidor MCP registra los spans al usar herramientas con task_id.')];
    }
    return {
        title: `${t.id ?? ''} · ${t.title ?? ''}`,
        badges,
        sections: [
            { id: 'dod', title: `Definition of Done${dod.length ? ` (${okCount}/${dod.length})` : ''}`, blocks: dodBlocks },
            { id: 'budget', title: 'Presupuesto', blocks: budgetBlocks },
            { id: 'spec', title: 'Spec', blocks: specBlocks },
            { id: 'trace', title: 'Traza del agente', blocks: traceBlocks },
        ],
    };
}
function blockHtml(b) {
    const cls = (base, extra) => [base, extra].filter(Boolean).join(' ');
    switch (b.k) {
        case 'msg': return `<div class="${cls('empty', b.cls)}" role="${esc(b.role)}">${esc(b.text)}</div>`;
        case 'line': return `<div class="${cls('sub', b.cls)}">${esc(b.text)}</div>`;
        case 'pre': return `<pre>${esc(b.text)}</pre>`;
        case 'bar': return `<div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Number(b.pct)}" aria-label="${esc(b.label)}"><span style="width:${Number(b.pct)}%"></span></div>`;
        case 'check': return `<ul class="check">${b.items.map((i) => `<li><span class="${cls('mark', i.ok ? 'ok' : '')}" aria-hidden="true">${i.ok ? '✓' : '○'}</span><span>${esc(i.text)}</span><span class="vh">${i.ok ? ' (cumplido)' : ' (pendiente)'}</span></li>`).join('')}</ul>`;
        case 'list': return `<ul>${b.items.map((i) => `<li class="${esc(i.cls)}">${esc(i.text)}</li>`).join('')}</ul>`;
        case 'table': return `<table><thead><tr>${b.head.map((h) => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${b.rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
        default: return '';
    }
}
export function renderCardHtml(task, trace) {
    const m = cardModel(task, trace ?? null, parseDod);
    const body = `<header><h1>${esc(m.title)}</h1><div class="sub">${m.badges.map((b) => `<span class="${['b', b.cls].filter(Boolean).join(' ')}">${esc(b.text)}</span>`).join('')}</div></header>
  <main>${m.sections.map((s) => `<h2 id="h-${s.id}">${esc(s.title)}</h2><section class="box" aria-labelledby="h-${s.id}">${s.blocks.map(blockHtml).join('')}</section>`).join('')}</main>`;
    return page(`${task?.id ?? 'Historia'} — AgileForge`, body);
}
export function renderMeetingHtml(meeting) {
    const turns = Array.isArray(meeting?.turns) ? meeting.turns : [];
    const items = Array.isArray(meeting?.action_items) ? meeting.action_items : [];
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
export function registerUiDetailResources(server, c) {
    server.resource('card-ui', new ResourceTemplate('ui://agileforge/card/{id}', {
        list: async () => {
            const res = await c.get('tasks', { compact: 1 });
            const tasks = Array.isArray(res?.tasks) ? res.tasks : [];
            return { resources: tasks.slice(0, 50).map((t) => ({ uri: `ui://agileforge/card/${enc(String(t.id))}`, name: `Ficha ${t.id}: ${t.title}`, mimeType: APP_MIME })) };
        },
    }), { mimeType: APP_MIME, description: 'Ficha de una historia: checklist DoD, spec y deriva, presupuesto y traza del agente (MCP App)' }, async (uri, v) => {
        const id = enc(String(v.id));
        const res = await c.get(`tasks/${id}`);
        // La traza es opcional para la ficha: si falla se muestra el motivo en su sección en lugar de ocultarlo.
        const trace = await c.get(`tasks/${id}/trace`).catch((e) => ({ error: e instanceof Error ? e.message : String(e) }));
        return { contents: [{ uri: uri.href, mimeType: APP_MIME, text: renderCardHtml(res?.task ?? res, trace), _meta: UI_META }] };
    });
    server.resource('meeting-ui', new ResourceTemplate('ui://agileforge/meeting/{id}', {
        list: async () => {
            const res = await c.get('meetings', { compact: 1, limit: 20 });
            const list = Array.isArray(res?.meetings) ? res.meetings : [];
            return { resources: list.map((m) => ({ uri: `ui://agileforge/meeting/${enc(String(m.id))}`, name: `Acta: ${m.title || m.topic || m.id}`, mimeType: APP_MIME })) };
        },
    }), { mimeType: APP_MIME, description: 'Acta de una reunión: resumen, resolución, acuerdos y transcripción (MCP App)' }, async (uri, v) => {
        const res = await c.get(`meetings/${enc(String(v.id))}`);
        return { contents: [{ uri: uri.href, mimeType: APP_MIME, text: renderMeetingHtml(res?.meeting ?? res), _meta: UI_META }] };
    });
}
/** URIs fijos de las vistas que declaran las herramientas en _meta.ui.resourceUri (spec MCP Apps 2026-01-26). */
export const CARD_VIEW_URI = 'ui://agileforge/card';
export const MEETING_VIEW_URI = 'ui://agileforge/meeting';
export const BOARD_VIEW_URI = 'ui://agileforge/board-view';
export const MCP_APP_PROTOCOL = '2026-01-26';
/**
 * Base común de las vistas MCP App dentro del iframe del host. Habla JSON-RPC 2.0 por postMessage:
 * ui/initialize → ui/notifications/initialized, entrega el structuredContent de cada
 * ui/notifications/tool-result a h.onResult y construye el DOM con textContent (nunca innerHTML).
 * Aplica el tema del host (hostContext) y fija el origen del host con la primera respuesta válida:
 * después descarta mensajes de cualquier otro origen. toolbar() añade «Actualizar» (si el host deja
 * a la vista llamar herramientas) y la hora de la última carga.
 * Autocontenida: se inyecta con toString(), así que no puede usar nada de fuera de su cuerpo.
 */
export function viewKit(win, doc, protocolVersion, appName, h) {
    const root = doc.getElementById('app');
    const htmlEl = doc.documentElement;
    let nextId = 1;
    let hostOrigin = null;
    let hostCaps = {};
    let loadedAt = null;
    const pending = {};
    // Un iframe con sandbox tiene origen opaco ('null'): ahí postMessage solo admite '*'.
    const target = () => (hostOrigin && hostOrigin !== 'null' && /^https?:\/\//.test(hostOrigin) ? hostOrigin : '*');
    const send = (msg) => win.parent.postMessage(msg, target());
    const notify = (method, params = {}) => send({ jsonrpc: '2.0', method, params });
    const request = (method, params) => new Promise((res, rej) => {
        const id = nextId++;
        pending[id] = { res, rej };
        send({ jsonrpc: '2.0', id, method, params });
    });
    const el = (tag, cls, text) => {
        const n = doc.createElement(tag);
        if (cls)
            n.className = cls;
        if (text !== undefined && text !== null)
            n.textContent = String(text);
        return n;
    };
    let lastHeight = -1;
    const resize = () => {
        const height = htmlEl.scrollHeight;
        if (height === lastHeight)
            return;
        lastHeight = height;
        notify('ui/notifications/size-changed', { height });
    };
    // Cambios de alto que no pasan por show() (fuentes, tema del host, ancho del marco) también se avisan.
    if (typeof win.ResizeObserver === 'function')
        new win.ResizeObserver(() => resize()).observe(htmlEl);
    const show = (...nodes) => { root.replaceChildren(...nodes); resize(); };
    const message = (text, cls = 'empty', role = 'status') => { const n = el('div', cls, text); n.setAttribute('role', role); return n; };
    const errText = (r) => (r && Array.isArray(r.content) && r.content[0] && r.content[0].text) || 'error desconocido';
    const HOST_VARS = {
        '--color-background-primary': '--bg', '--color-background-secondary': '--card', '--color-text-primary': '--fg',
        '--color-text-secondary': '--mut', '--color-border-primary': '--bd', '--font-sans': '--font',
    };
    function applyHostContext(ctx) {
        if (!ctx || typeof ctx !== 'object')
            return;
        if ((ctx.theme === 'light' || ctx.theme === 'dark') && htmlEl.setAttribute)
            htmlEl.setAttribute('data-theme', ctx.theme);
        const vars = ctx.styles && ctx.styles.variables;
        if (vars && typeof vars === 'object' && htmlEl.style && htmlEl.style.setProperty) {
            for (const k of Object.keys(vars)) {
                const v = vars[k];
                if (HOST_VARS[k] && typeof v === 'string' && v.length < 200 && !/[;{}<]/.test(v))
                    htmlEl.style.setProperty(HOST_VARS[k], v);
            }
        }
    }
    function block(b) {
        const join = (base, extra) => [base, extra].filter(Boolean).join(' ');
        if (b.k === 'msg')
            return message(b.text, join('empty', b.cls), b.role || 'status');
        if (b.k === 'line')
            return el('div', join('sub', b.cls), b.text);
        if (b.k === 'pre')
            return el('pre', '', b.text);
        if (b.k === 'bar') {
            const bar = el('div', 'bar');
            bar.setAttribute('role', 'progressbar');
            bar.setAttribute('aria-valuemin', '0');
            bar.setAttribute('aria-valuemax', '100');
            bar.setAttribute('aria-valuenow', String(b.pct));
            bar.setAttribute('aria-label', b.label);
            const fill = el('span');
            fill.style.width = `${Number(b.pct)}%`;
            bar.appendChild(fill);
            return bar;
        }
        if (b.k === 'check') {
            const ul = el('ul', 'check');
            for (const i of b.items) {
                const li = el('li');
                const mark = el('span', i.ok ? 'mark ok' : 'mark', i.mark || (i.ok ? '✓' : '○'));
                mark.setAttribute('aria-hidden', 'true');
                li.appendChild(mark);
                li.appendChild(el('span', '', i.text));
                if (i.badge)
                    li.appendChild(el('span', 'b', i.badge));
                if (!i.mark)
                    li.appendChild(el('span', 'vh', i.ok ? ' (cumplido)' : ' (pendiente)'));
                ul.appendChild(li);
            }
            return ul;
        }
        if (b.k === 'list') {
            const ul = el('ul');
            for (const i of b.items)
                ul.appendChild(el('li', i.cls, i.text));
            return ul;
        }
        if (b.k === 'turns') {
            const wrap = el('div');
            for (const t of b.items) {
                const d = el('div', 'turn');
                d.appendChild(el('span', 'who', t.who));
                if (t.when)
                    d.appendChild(el('span', 'sub', ` ${t.when}`));
                d.appendChild(el('pre', '', t.text));
                wrap.appendChild(d);
            }
            return wrap;
        }
        if (b.k === 'table') {
            const table = el('table');
            const thead = el('thead');
            const hr = el('tr');
            for (const hd of b.head) {
                const th = el('th', '', hd);
                th.setAttribute('scope', 'col');
                hr.appendChild(th);
            }
            thead.appendChild(hr);
            table.appendChild(thead);
            const tbody = el('tbody');
            for (const r of b.rows) {
                const tr = el('tr');
                for (const c of r)
                    tr.appendChild(el('td', '', c));
                tbody.appendChild(tr);
            }
            table.appendChild(tbody);
            return table;
        }
        return el('div');
    }
    /** Cabecera + secciones { id, title, blocks } del mismo modelo que pinta el servidor. */
    function sections(title, badges, secs, toolbarNode) {
        const header = el('header');
        header.appendChild(el('h1', '', title));
        const sub = el('div', 'sub');
        for (const b of badges)
            sub.appendChild(el('span', b.cls ? `b ${b.cls}` : 'b', b.text));
        header.appendChild(sub);
        if (toolbarNode)
            header.appendChild(toolbarNode);
        const main = el('main');
        for (const s of secs) {
            const hd = el('h2', '', s.title);
            hd.setAttribute('id', `h-${s.id}`);
            const box = el('section', 'box');
            box.setAttribute('aria-labelledby', `h-${s.id}`);
            for (const b of s.blocks)
                box.appendChild(block(b));
            main.appendChild(hd);
            main.appendChild(box);
        }
        return [header, main];
    }
    const deliver = (sc) => { loadedAt = new Date(); h.onResult(sc || {}); };
    /** Hora de la última carga y, si el host lo permite, botón que vuelve a llamar a la herramienta. */
    function toolbar(call) {
        const bar = el('div', 'toolbar');
        const stamp = el('span', 'sub', loadedAt ? `Actualizado a las ${loadedAt.toTimeString().slice(0, 8)}` : '');
        stamp.setAttribute('aria-live', 'polite');
        bar.appendChild(stamp);
        if (!call || !hostCaps.serverTools)
            return bar;
        const btn = el('button', 'btn', 'Actualizar');
        btn.setAttribute('type', 'button');
        const err = el('span', 'bad');
        err.setAttribute('role', 'alert');
        const onClick = () => {
            if (btn.disabled)
                return;
            btn.disabled = true;
            btn.textContent = 'Actualizando…';
            err.textContent = '';
            request('tools/call', call)
                .then((r) => { if (r && r.isError)
                throw new Error(errText(r)); deliver(r && r.structuredContent); })
                .catch((e) => {
                btn.disabled = false;
                btn.textContent = 'Actualizar';
                err.textContent = `No se pudo actualizar: ${e.message}`;
                resize();
            });
        };
        if (typeof btn.addEventListener === 'function')
            btn.addEventListener('click', onClick);
        bar.appendChild(btn);
        bar.appendChild(err);
        return bar;
    }
    win.addEventListener('message', (ev) => {
        if (ev.source !== win.parent)
            return;
        const origin = typeof ev.origin === 'string' ? ev.origin : '';
        if (hostOrigin !== null && origin !== hostOrigin)
            return;
        const m = ev.data;
        if (!m || m.jsonrpc !== '2.0')
            return;
        if (hostOrigin === null)
            hostOrigin = origin;
        if (m.method === undefined && m.id !== undefined && pending[m.id]) {
            const p = pending[m.id];
            delete pending[m.id];
            if (m.error)
                p.rej(new Error(m.error.message || 'error del host'));
            else
                p.res(m.result);
            return;
        }
        if (m.method === 'ui/notifications/tool-result') {
            const r = m.params || {};
            if (r.isError)
                show(message(`${h.failed}: ${errText(r)}.`, 'empty bad', 'alert'));
            else
                deliver(r.structuredContent);
        }
        else if (m.method === 'ui/notifications/host-context-changed') {
            applyHostContext(m.params);
        }
        else if (m.method === 'ui/notifications/tool-cancelled') {
            show(message(h.cancelled));
        }
        else if (m.method === 'ui/resource-teardown' && m.id !== undefined) {
            send({ jsonrpc: '2.0', id: m.id, result: {} });
        }
    });
    show(message(h.loading));
    request('ui/initialize', { appInfo: { name: appName, version: '1.2.0' }, appCapabilities: {}, protocolVersion })
        .then((res) => {
        hostCaps = (res && res.hostCapabilities) || {};
        applyHostContext(res && res.hostContext);
        notify('ui/notifications/initialized');
    })
        .catch((e) => show(message(`El host no aceptó la vista: ${e.message}`, 'empty bad', 'alert')));
    return { el, show, message, block, sections, toolbar, request, errText, caps: () => hostCaps };
}
/** Vista de get_task: ficha con el mismo cardModel que el servidor y la traza pedida con tools/call. */
export function cardViewMain(win, doc, kitFn, parseDodFn, cardModelFn, protocolVersion) {
    let current = null;
    const kit = kitFn(win, doc, protocolVersion, 'agileforge-card', {
        loading: 'Cargando la historia…',
        cancelled: 'La consulta se canceló. Vuelve a pedir get_task para ver la ficha.',
        failed: 'No se pudo cargar la historia',
        onResult(sc) {
            const task = sc && sc.task;
            if (!task) {
                current = null;
                kit.show(kit.message('La respuesta no trae ninguna historia. Pide get_task con un task_id existente.'));
                return;
            }
            current = { task, trace: undefined };
            render();
            loadTrace(task);
        },
    });
    function render() {
        if (!current)
            return;
        const m = cardModelFn(current.task, current.trace, parseDodFn);
        kit.show(...kit.sections(m.title, m.badges, m.sections, kit.toolbar({ name: 'get_task', arguments: { task_id: String(current.task.id) } })));
    }
    function loadTrace(task) {
        if (!kit.caps().serverTools) {
            current = { task, trace: { unavailable: true } };
            render();
            return;
        }
        kit.request('tools/call', { name: 'get_task_trace', arguments: { task_id: String(task.id), summary_only: true } })
            .then((r) => {
            if (!current || current.task !== task)
                return;
            current = { task, trace: r && r.isError ? { error: kit.errText(r) } : (r && r.structuredContent) || {} };
            render();
        })
            .catch((e) => {
            if (!current || current.task !== task)
                return;
            current = { task, trace: { error: e.message } };
            render();
        });
    }
}
/** Modelo del acta (cabecera y secciones). Autocontenida: la vista la inyecta con toString(). */
export function meetingModel(mt) {
    const turns = Array.isArray(mt?.turns) ? mt.turns : [];
    const items = Array.isArray(mt?.action_items) ? mt.action_items : [];
    const msg = (text) => ({ k: 'msg', text, cls: '', role: 'status' });
    const secs = [];
    if (mt?.summary)
        secs.push({ id: 'summary', title: 'Resumen', blocks: [{ k: 'pre', text: String(mt.summary) }] });
    if (mt?.resolution)
        secs.push({ id: 'resolution', title: 'Resolución', blocks: [{ k: 'pre', text: String(mt.resolution) }] });
    secs.push({
        id: 'actions', title: `Acuerdos (${items.length})`,
        blocks: items.length
            ? [{ k: 'check', items: items.map((i) => ({ text: typeof i === 'string' ? i : String(i?.title ?? i?.text ?? JSON.stringify(i)), ok: false, mark: '→', badge: i && typeof i === 'object' && i.assigned_to ? String(i.assigned_to) : '' })) }]
            : [msg('Sin acuerdos registrados. Ciérrala con close_meeting para generarlos.')],
    });
    secs.push({
        id: 'turns', title: 'Transcripción',
        blocks: turns.length
            ? [{ k: 'turns', items: turns.map((t) => ({ who: String(t.name || t.role_id || '?'), when: String(t.timestamp || ''), text: String(t.statement ?? '') })) }]
            : [msg('La reunión aún no tiene intervenciones.')],
    });
    const badges = [mt?.type, mt?.status, `${turns.length} intervenciones`].filter(Boolean).map((t) => ({ text: String(t), cls: '' }));
    return { title: String(mt?.title || mt?.topic || 'Reunión'), badges, sections: secs };
}
/** Vista de get_meeting: acta pintada desde el structuredContent. */
export function meetingViewMain(win, doc, kitFn, meetingModelFn, protocolVersion) {
    const kit = kitFn(win, doc, protocolVersion, 'agileforge-meeting', {
        loading: 'Cargando el acta…',
        cancelled: 'La consulta se canceló. Vuelve a pedir get_meeting para ver el acta.',
        failed: 'No se pudo cargar la reunión',
        onResult(sc) {
            const mt = sc && (sc.meeting || sc);
            if (!mt || (!mt.id && !mt.title && !mt.topic && !Array.isArray(mt.turns))) {
                kit.show(kit.message('La respuesta no trae ninguna reunión. Pide get_meeting con un meeting_id existente.'));
                return;
            }
            const m = meetingModelFn(mt);
            kit.show(...kit.sections(m.title, m.badges, m.sections, kit.toolbar(mt.id ? { name: 'get_meeting', arguments: { meeting_id: String(mt.id) } } : null)));
        },
    });
}
/** Modelo del tablero a partir de get_overview. Autocontenida: la vista la inyecta con toString(). */
export function boardModel(ov) {
    const STATUS = [['backlog', 'Backlog'], ['en_progreso', 'En progreso'], ['revision', 'Revisión'], ['completada', 'Completada']];
    const msg = (text) => ({ k: 'msg', text, cls: '', role: 'status' });
    const sp = ov?.sprint;
    const cols = ov?.columns || {};
    const tasks = Array.isArray(ov?.tasks) ? ov.tasks : [];
    const secs = [];
    if (sp) {
        const pct = Math.max(0, Math.min(100, Math.round(Number(sp.progress_pct ?? 0))));
        secs.push({ id: 'sprint', title: `Sprint ${sp.number ?? ''}`.trim(), blocks: [
                { k: 'line', text: `${sp.name || ''}${sp.goal ? ` — ${sp.goal}` : ''}`, cls: '' },
                { k: 'line', text: `${sp.points_done ?? 0}/${sp.points_total ?? 0} pts (${pct} %) · ${sp.days_remaining ?? '?'} días restantes`, cls: '' },
                { k: 'bar', pct, label: 'Avance del sprint' },
            ] });
    }
    else {
        secs.push({ id: 'sprint', title: 'Sprint', blocks: [msg('No hay sprint activo. Inícialo con start_sprint.')] });
    }
    secs.push({ id: 'columns', title: 'Columnas', blocks: [{ k: 'table', head: ['Estado', 'Historias', 'Puntos'],
                rows: STATUS.map(([k, label]) => [label, String(cols[k]?.count ?? tasks.filter((t) => t.status === k).length), String(cols[k]?.points ?? '—')]) }] });
    for (const [k, label] of STATUS) {
        const list = tasks.filter((t) => t.status === k);
        secs.push({ id: `st-${k}`, title: `${label} (${list.length})`, blocks: list.length
                ? [{ k: 'check', items: list.map((t) => ({ text: `${t.id} · ${t.title ?? ''}${t.role_name ? ` — ${t.role_name}` : ''}`, ok: k === 'completada', mark: k === 'completada' ? '✓' : '•', badge: t.locked_by ? `en uso: ${t.locked_agent || t.locked_by}` : '' })) }]
                : [msg('Sin historias en esta columna.')] });
    }
    const working = Array.isArray(ov?.working) ? ov.working : [];
    secs.push({ id: 'working', title: 'Quién trabaja en qué', blocks: working.length
            ? [{ k: 'list', items: working.map((w) => ({ text: `${w.name || w.role_id}: ${w.task_id} · ${w.task_title ?? ''}`, cls: '' })) }]
            : [msg('Nadie tiene una historia tomada ahora mismo.')] });
    const badges = ov?.since_yesterday
        ? [{ text: `${ov.since_yesterday.completed ?? 0} completadas desde ayer`, cls: 'ok' }, { text: `${ov.since_yesterday.to_review ?? 0} a revisión`, cls: '' }]
        : [];
    return { title: `Tablero · ${ov?.project?.name || ov?.project?.id || 'proyecto activo'}`, badges, sections: secs };
}
/** Vista de get_overview: tablero (sprint, columnas, historias por estado y quién trabaja). */
export function boardViewMain(win, doc, kitFn, boardModelFn, protocolVersion) {
    const kit = kitFn(win, doc, protocolVersion, 'agileforge-board', {
        loading: 'Cargando el tablero…',
        cancelled: 'La consulta se canceló. Vuelve a pedir get_overview para ver el tablero.',
        failed: 'No se pudo cargar el tablero',
        onResult(sc) {
            if (!sc || (!sc.columns && !Array.isArray(sc.tasks))) {
                kit.show(kit.message('La respuesta no trae el tablero. Pide get_overview.'));
                return;
            }
            const m = boardModelFn(sc);
            const args = sc.project && sc.project.id ? { project: String(sc.project.id) } : {};
            kit.show(...kit.sections(m.title, m.badges, m.sections, kit.toolbar({ name: 'get_overview', arguments: args })));
        },
    });
}
function viewHtml(title, call) {
    return page(title, `<div id="app" aria-live="polite"></div><script>${call.replace(/<\/script/gi, '<\\/script')}</script>`);
}
const P = JSON.stringify(MCP_APP_PROTOCOL);
/** HTML estático de cada vista: CSS común + su script, sin datos del panel. */
export function renderCardViewHtml() {
    return viewHtml('Ficha — AgileForge', `(${cardViewMain.toString()})(window, document, (${viewKit.toString()}), (${parseDod.toString()}), (${cardModel.toString()}), ${P});`);
}
export function renderMeetingViewHtml() {
    return viewHtml('Acta — AgileForge', `(${meetingViewMain.toString()})(window, document, (${viewKit.toString()}), (${meetingModel.toString()}), ${P});`);
}
export function renderBoardViewHtml() {
    return viewHtml('Tablero — AgileForge', `(${boardViewMain.toString()})(window, document, (${viewKit.toString()}), (${boardModel.toString()}), ${P});`);
}
export function registerCardViewResource(server) {
    const views = [
        ['card-view', CARD_VIEW_URI, 'Vista MCP App de get_task: pinta la ficha (DoD, presupuesto, spec y deriva, traza) desde el resultado de la herramienta', renderCardViewHtml],
        ['meeting-view', MEETING_VIEW_URI, 'Vista MCP App de get_meeting: acta con resumen, resolución, acuerdos y transcripción', renderMeetingViewHtml],
        ['board-view', BOARD_VIEW_URI, 'Vista MCP App de get_overview: sprint, columnas, historias por estado y quién trabaja en qué', renderBoardViewHtml],
    ];
    for (const [name, uri, description, render] of views) {
        server.resource(name, uri, { mimeType: APP_MIME, description, _meta: UI_META }, async (u) => ({ contents: [{ uri: u.href, mimeType: APP_MIME, text: render(), _meta: UI_META }] }));
    }
}
