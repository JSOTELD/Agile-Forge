/** Recurso MCP App (ui://agileforge/board): vista interactiva HTML autocontenida del tablero. */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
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
}
