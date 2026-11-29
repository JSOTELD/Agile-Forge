import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { VERSION, type AppConfig } from '../config/env.js';
import type { AgileDatabase } from '../db/database.js';
import { DomainError } from '../domain/types.js';
import { createAgileForgeMcpServer } from '../mcp/server.js';
import { buildFullState, handleTasksPhpAction } from './tasksBridge.js';
import type { BitacoraService } from '../services/BitacoraService.js';
import type { BoardExtrasService } from '../services/BoardExtrasService.js';
import type { DirectorService } from '../services/DirectorService.js';
import type { EventBus } from '../services/EventBus.js';
import type { LlmService } from '../services/LlmService.js';
import type { RoleRegistry } from '../services/RoleRegistry.js';
import type { StandardsCatalog } from '../services/StandardsCatalog.js';
import type { TaskService } from '../services/TaskService.js';

const MAX_BODY_BYTES = 1_048_576;
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

class PayloadTooLargeError extends Error {}

function timingSafeMatch(a: string, b: string): boolean {
  if (!a || !b) return false;
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

function isLoopbackHost(val: string | undefined): boolean {
  if (!val) return false;
  const h = val.startsWith('[') ? val.slice(0, val.indexOf(']') + 1).toLowerCase() : val.split(':')[0].toLowerCase();
  return LOOPBACK_HOSTS.has(h);
}

function readJson(req: http.IncomingMessage): Promise<any> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (c: Buffer) => {
      total += c.length;
      if (total > MAX_BODY_BYTES) {
        req.destroy();
        reject(new PayloadTooLargeError());
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) return resolve({});
      try { resolve(JSON.parse(raw)); } catch (e) { reject(e); }
    });
    req.on('error', reject);
  });
}

function sendJson(res: http.ServerResponse, status: number, data: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

export interface HttpDeps {
  cfg: AppConfig;
  adb: AgileDatabase;
  tasks: TaskService;
  extras: BoardExtrasService;
  roles: RoleRegistry;
  standards: StandardsCatalog;
  bitacora: BitacoraService;
  llm: LlmService;
  director: DirectorService;
  bus: EventBus;
}

export async function startUnifiedHttpServer(deps: HttpDeps): Promise<{ server: http.Server; port: number }> {
  const { cfg, adb, tasks, extras, roles, standards, bitacora, llm, director, bus } = deps;
  const enforceLoopback = LOOPBACK_HOSTS.has(cfg.host.toLowerCase());
  const webDir = path.join(cfg.rootDir, 'src', 'web');
  const publicDir = path.join(cfg.rootDir, 'public');
  const mimeTypes: Record<string, string> = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.svg': 'image/svg+xml',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.html': 'text/html; charset=utf-8',
  };

  const serveSafeStatic = (res: http.ServerResponse, baseDir: string, relPath: string): boolean => {
    if (relPath.includes('\0') || /(^|[\\/])\.\.([\\/]|$)/.test(relPath)) return false;
    const baseReal = fs.existsSync(baseDir) ? fs.realpathSync(baseDir) : baseDir;
    const full = path.resolve(baseReal, relPath.replace(/^\/+/, ''));
    const normBase = baseReal.replace(/\\/g, '/').replace(/\/+$/, '') + '/';
    const normFull = full.replace(/\\/g, '/');
    const inside = process.platform === 'win32'
      ? normFull.toLowerCase().startsWith(normBase.toLowerCase())
      : normFull.startsWith(normBase);
    if (!inside || !fs.existsSync(full) || !fs.statSync(full).isFile()) return false;
    const ext = path.extname(full).toLowerCase();
    res.writeHead(200, {
      'content-type': mimeTypes[ext] || 'application/octet-stream',
      'cache-control': ext === '.png' || ext === '.jpg' ? 'public, max-age=86400' : 'no-cache',
    });
    fs.createReadStream(full).pipe(res);
    return true;
  };

  const httpServer = http.createServer(async (req, res) => {
    try {
      if (enforceLoopback) {
        if (!isLoopbackHost(req.headers.host)) return sendJson(res, 403, { error: 'Forbidden: Host debe ser localhost/loopback' });
        if (req.headers.origin) {
          try {
            if (!LOOPBACK_HOSTS.has(new URL(req.headers.origin).hostname.toLowerCase())) {
              return sendJson(res, 403, { error: 'Forbidden: Origin externo no permitido' });
            }
          } catch {
            return sendJson(res, 403, { error: 'Forbidden: Origin inválido' });
          }
        }
      }

      const fullUrl = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
      const pathname = fullUrl.pathname;
      const method = (req.method || 'GET').toUpperCase();

      if ((pathname === '/' || pathname === '/index.html') && method === 'GET') {
        const indexFile = path.join(webDir, 'index.html');
        let html = fs.existsSync(indexFile) ? fs.readFileSync(indexFile, 'utf8') : '<h1>AgileForge v4</h1>';
        const jsDir = path.join(publicDir, 'js');
        const imports: Record<string, string> = {};
        if (fs.existsSync(jsDir)) {
          for (const f of fs.readdirSync(jsDir).filter((x) => x.endsWith('.js'))) {
            imports[`./assets/js/${f}`] = `./assets/js/${f}?v=${VERSION}`;
          }
        }
        html = html
          .replace(/__AGILEFORGE_TOKEN__/g, cfg.apiToken)
          .replace(/__AGILEFORGE_VERSION__/g, VERSION)
          .replace('__AGILEFORGE_IMPORTMAP__', JSON.stringify({ imports }));
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' });
        res.end(html);
        return;
      }

      if ((pathname === '/styles.css' || pathname === '/app.js' || pathname === '/v4-live.js') && method === 'GET') {
        if (serveSafeStatic(res, webDir, pathname.slice(1))) return;
      }

      if (pathname.startsWith('/assets/') && method === 'GET') {
        if (serveSafeStatic(res, publicDir, pathname.slice('/assets/'.length))) return;
        return sendJson(res, 404, { error: 'Asset not found' });
      }

      if (pathname === '/api/health' && method === 'GET') {
        return sendJson(res, 200, { ok: true, engine: 'agileforge-v4', version: VERSION, transport: 'http+sse+mcp' });
      }

      const headerToken =
        (typeof req.headers['x-agileforge-token'] === 'string' ? req.headers['x-agileforge-token'].trim() : '') ||
        ((req.headers.authorization || '').match(/^Bearer\s+(.+)$/i)?.[1]?.trim() || '');

      let authKind: 'full' | 'view' | 'none' = 'none';
      if (timingSafeMatch(headerToken, cfg.apiToken)) authKind = 'full';
      else if (timingSafeMatch(headerToken, cfg.viewToken)) authKind = 'view';

      if (pathname === '/mcp') {
        if (authKind === 'none') return sendJson(res, 401, { error: 'Unauthorized' });
        if (method !== 'POST') return sendJson(res, 405, { error: 'Method Not Allowed' });
        const body = await readJson(req);
        const mcpServer = createAgileForgeMcpServer(deps, authKind === 'view' ? 'vista' : 'control');
        const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
        res.on('close', () => {
          transport.close().catch(() => {});
          mcpServer.close().catch(() => {});
        });
        await mcpServer.connect(transport);
        await transport.handleRequest(req, res, body);
        return;
      }

      if (pathname === '/api/events/stream' && method === 'GET') {
        res.writeHead(200, {
          'content-type': 'text/event-stream; charset=utf-8',
          'cache-control': 'no-cache, no-transform',
          connection: 'keep-alive',
        });
        res.write(`event: connected\ndata: ${JSON.stringify({ version: VERSION })}\n\n`);
        const unsub = bus.subscribe((ev) => res.write(`event: ${ev.type}\ndata: ${JSON.stringify(ev)}\n\n`));
        req.on('close', () => unsub());
        return;
      }

      if (!pathname.startsWith('/api/')) return sendJson(res, 404, { error: 'Not Found' });
      if (authKind === 'none') return sendJson(res, 401, { error: 'No autorizado: token ausente o inválido' });
      if (authKind === 'view' && method !== 'GET') return sendJson(res, 403, { error: 'Token de vista: solo se permite GET' });

      const segs = pathname.slice(5).split('/').filter(Boolean).map(decodeURIComponent);
      const [resName, id, sub, sub2] = segs;
      const qp = (k: string) => fullUrl.searchParams.get(k) || undefined;

      // Puente compatible con la UI completa de v3 (/api/tasks.php)
      if (resName === 'tasks.php') {
        if (authKind === 'view') return sendJson(res, 403, { error: 'Token de vista no permitido en tasks.php' });
        if (method === 'GET') {
          if (qp('action') === 'graph_health') return sendJson(res, 200, { success: true, ...bitacora.getGraphHealth() });
          return sendJson(res, 200, buildFullState(deps, adb));
        }
        if (method === 'POST') {
          const body = await readJson(req);
          const action = String(body.action || '');
          const result = await handleTasksPhpAction(action, body, deps, adb);
          return sendJson(res, 200, result);
        }
      }

      if (resName === 'overview' && method === 'GET') return sendJson(res, 200, { success: true, ...tasks.getOverview(qp('project')) });
      if (resName === 'events' && method === 'GET') return sendJson(res, 200, { success: true, ...extras.getActivity(qp('project'), Number(qp('limit') || 30)) });
      if (resName === 'search' && method === 'GET') return sendJson(res, 200, { success: true, ...tasks.searchBoard(qp('q') || '', (qp('scope') || 'all') as any, qp('project'), Number(qp('limit') || 15)) });
      if (resName === 'leases' && method === 'GET') return sendJson(res, 200, { success: true, ...tasks.listFileLeases(qp('project'), qp('task_id')) });
      if (resName === 'usage' && method === 'POST') return sendJson(res, 201, { success: true, usage: tasks.reportUsage(await readJson(req)) });

      if (resName === 'sprint') {
        if (id === 'status' && method === 'GET') return sendJson(res, 200, { success: true, ...extras.getSprintStatus(qp('project')) });
        if (id === 'start' && method === 'POST') return sendJson(res, 201, { success: true, ...extras.startSprint(await readJson(req)) });
      }

      if (resName === 'decisions') {
        if (method === 'GET') return sendJson(res, 200, { success: true, ...extras.listDecisions(qp('project'), Number(qp('limit') || 10)) });
        if (method === 'POST') return sendJson(res, 201, { success: true, ...extras.recordDecision(await readJson(req)) });
      }

      if (resName === 'memories') {
        if (!id && method === 'GET') return sendJson(res, 200, { success: true, ...extras.listMemories({ project: qp('project'), role: qp('role'), node_type: qp('type'), active_only: qp('active_only') !== '0', limit: Number(qp('limit') || 30) }) });
        if (!id && method === 'POST') return sendJson(res, 201, { success: true, ...extras.remember(await readJson(req)) });
        if (id && !sub && method === 'GET') return sendJson(res, 200, { success: true, ...extras.getMemory(id) });
        if (id && sub === 'forget' && method === 'POST') {
          const b = await readJson(req);
          return sendJson(res, 200, { success: true, ...extras.forget(id, Boolean(b.hard_delete)) });
        }
      }

      if (resName === 'meetings') {
        if (!id && method === 'GET') return sendJson(res, 200, { success: true, ...extras.listMeetings(qp('project'), Number(qp('limit') || 10), qp('compact') !== '0') });
        if (!id && method === 'POST') return sendJson(res, 201, { success: true, ...extras.startMeeting(await readJson(req)) });
        if (id && !sub && method === 'GET') return sendJson(res, 200, { success: true, ...extras.getMeeting(id) });
        if (id && sub === 'turns' && method === 'POST') return sendJson(res, 201, { success: true, ...extras.addMeetingTurn(id, await readJson(req)) });
        if (id && sub === 'close' && method === 'POST') return sendJson(res, 200, { success: true, ...extras.closeMeeting(id, await readJson(req)) });
      }

      if (resName === 'projects') {
        if (!id && method === 'GET') return sendJson(res, 200, { success: true, ...tasks.listProjects() });
        if (!id && method === 'POST') {
          const b = await readJson(req);
          return sendJson(res, 201, { success: true, ...tasks.createProject(b.name || '', b.path || '.') });
        }
        if (id && sub === 'switch' && method === 'POST') return sendJson(res, 200, { success: true, ...tasks.switchProject(id) });
      }

      if (resName === 'settings' && id === 'human-signoff') {
        if (method === 'GET') return sendJson(res, 200, { success: true, enabled: tasks.isHumanSignoffEnabled(qp('project')) });
        if (method === 'POST') {
          const b = await readJson(req);
          return sendJson(res, 200, { success: true, ...tasks.setHumanSignoff(Boolean(b.enabled), b.project_id) });
        }
      }

      if (resName === 'standards' && method === 'GET') {
        if (!id) {
          const list = standards.list(qp('role'), qp('q'));
          return sendJson(res, 200, { success: true, count: list.length, standards: list });
        }
        const std = standards.get(id);
        if (!std) return sendJson(res, 404, { error: `Estándar '${id}' no encontrado` });
        return sendJson(res, 200, { success: true, standard: std });
      }

      if (resName === 'roles' && method === 'GET') {
        if (!id) return sendJson(res, 200, { success: true, roles: roles.all() });
        const r = roles.get(id);
        if (!r) return sendJson(res, 404, { error: 'Rol no encontrado' });
        return sendJson(res, 200, { success: true, brief: r });
      }

      if (resName === 'local-ai' && id === 'detect' && method === 'GET') {
        return sendJson(res, 200, { success: true, ...(await llm.detectLocalAi()) });
      }

      if (resName === 'graph') {
        if (id === 'health' && method === 'GET') return sendJson(res, 200, { success: true, ...bitacora.getGraphHealth() });
        if (id === 'sync' && method === 'POST') {
          const b = await readJson(req);
          return sendJson(res, 200, { success: true, ...bitacora.sync({ dryRun: Boolean(b.dry_run), projectId: b.project_id }) });
        }
      }

      if (resName === 'director' && method === 'POST') {
        const b = await readJson(req);
        return sendJson(res, 200, { success: true, ...(await director.runInstruction(b.instruction || '')) });
      }

      if (resName === 'chat') {
        if (method === 'GET') return sendJson(res, 200, { success: true, ...director.listMessages(Number(qp('limit') || 30)) });
        if (method === 'POST') {
          const b = await readJson(req);
          return sendJson(res, 200, { success: true, ...(await director.askAgent(b.role_id || b.target_role || '', b.message || '')) });
        }
      }

      if (resName === 'tasks') {
        if (!id && method === 'GET') {
          const list = tasks.listTasks({ status: qp('status'), role: qp('role'), priority: qp('priority'), project: qp('project'), compact: qp('compact') !== '0' });
          return sendJson(res, 200, { success: true, count: list.length, tasks: list });
        }
        if (!id && method === 'POST') return sendJson(res, 201, { success: true, task: tasks.createTask(await readJson(req)) });
        if (id === 'next' && !sub && method === 'GET') return sendJson(res, 200, { success: true, ...tasks.getNextUnblockedTask(qp('project'), qp('role')) });
        if (id === 'batch' && !sub && method === 'POST') {
          const b = await readJson(req);
          return sendJson(res, 201, { success: true, ...tasks.batchCreate(b.tasks, b.client) });
        }
        if (id && !sub && method === 'GET') return sendJson(res, 200, { success: true, task: tasks.getTask(id) });
        if (id && sub === 'claim' && method === 'POST') {
          const b = await readJson(req);
          return sendJson(res, 200, { success: true, ...tasks.claimTask(id, b.role_key || b.role || '', b.client) });
        }
        if (id && sub === 'status' && method === 'POST') {
          const b = await readJson(req);
          return sendJson(res, 200, { success: true, ...tasks.updateTaskStatus(id, b.status, b.note, b.role_key || b.role, b.client) });
        }
        if (id && sub === 'comments' && method === 'POST') return sendJson(res, 201, { success: true, ...tasks.addComment(id, await readJson(req)) });
        if (id && sub === 'review' && method === 'POST') return sendJson(res, 200, { success: true, ...tasks.reviewTask(id, await readJson(req)) });
        if (id && sub === 'heartbeat' && method === 'POST') {
          const b = await readJson(req);
          return sendJson(res, 200, { success: true, ...tasks.heartbeatTask(id, b.role_key || b.role || '', b.client) });
        }
        if (id && sub === 'handoff' && method === 'POST') return sendJson(res, 200, { success: true, ...tasks.handoffTask(id, await readJson(req)) });
        if (id && sub === 'plan' && !sub2 && method === 'POST') return sendJson(res, 200, { success: true, ...tasks.submitPlan(id, await readJson(req)) });
        if (id && sub === 'plan' && sub2 === 'approve' && method === 'POST') return sendJson(res, 200, { success: true, ...tasks.approvePlan(id, await readJson(req)) });
        if (id && sub === 'git' && method === 'POST') return sendJson(res, 200, { success: true, ...tasks.linkGit(id, await readJson(req)) });
        if (id && sub === 'leases' && sub2 === 'release' && method === 'POST') {
          const b = await readJson(req);
          return sendJson(res, 200, { success: true, ...tasks.releaseFiles(id, b.files, b.client) });
        }
        if (id && sub === 'leases' && !sub2 && method === 'POST') return sendJson(res, 200, { success: true, ...tasks.reserveFiles(id, await readJson(req)) });
        if (id && sub === 'submit-review' && method === 'POST') return sendJson(res, 200, { success: true, ...tasks.submitForReview(id, await readJson(req)) });
      }

      return sendJson(res, 404, { error: `Ruta no encontrada: ${method} ${pathname}` });
    } catch (err: any) {
      if (err instanceof PayloadTooLargeError) return sendJson(res, 413, { error: 'Payload Too Large (max 1 MB)' });
      if (err instanceof DomainError) return sendJson(res, err.statusCode, { error: err.message, ...(err.extra || {}) });
      if (err instanceof SyntaxError) return sendJson(res, 400, { error: 'JSON inválido' });
      return sendJson(res, 500, { error: err?.message || 'Error interno del servidor' });
    }
  });

  await new Promise<void>((resolve, reject) => {
    httpServer.once('error', reject);
    httpServer.listen(cfg.port, cfg.host, () => resolve());
  });
  const addr = httpServer.address();
  return { server: httpServer, port: typeof addr === 'object' && addr ? addr.port : cfg.port };
}
