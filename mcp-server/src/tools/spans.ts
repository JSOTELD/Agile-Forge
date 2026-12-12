/**
 * Traza OTel GenAI por historia: cada llamada a una herramienta con task_id se registra como span
 * (gen_ai.operation.name = execute_tool) hijo de un span raíz invoke_agent, en el panel (POST spans).
 * Un trace_id por historia y sesión: tras TRACE_IDLE_MS sin llamadas sobre la historia empieza un trace nuevo
 * (el raíz invoke_agent no abarca horas de inactividad). Envío por lotes, sin bloquear la respuesta de la
 * herramienta y con reintento acotado si el panel no responde. AGILEFORGE_TRACE=0 lo desactiva.
 */
import { randomBytes } from 'node:crypto';
import { ApiError } from '../client.js';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { WriteClient } from '../client-write.js';

type Span = {
  trace_id: string;
  span_id: string;
  parent_span_id?: string;
  name: string;
  task_id: string;
  start_ns: string;
  end_ns: string;
  status: 'ok' | 'error';
  attributes: Record<string, string | number | boolean>;
};

/** Sesión de un agente sobre una historia: un trace y su span raíz invoke_agent, que se alarga con cada llamada. */
type TaskTrace = { taskId: string; sessionId: string; traceId: string; rootId: string; startNs: string; endNs: string; errors: number; dirty: boolean; lastMs: number };
type Pending = { span: Span; tries: number };

const hex = (bytes: number) => randomBytes(bytes).toString('hex');
/**
 * Reloj en ns Unix con resolución de hrtime: se ancla una vez a Date.now() y avanza con el reloj monótono,
 * así dos llamadas en el mismo milisegundo no quedan con la misma marca y un ajuste del reloj del sistema
 * no produce spans con fin anterior al inicio.
 */
const EPOCH_OFFSET_NS = BigInt(Date.now()) * 1_000_000n - process.hrtime.bigint();
export const nowNs = () => (EPOCH_OFFSET_NS + process.hrtime.bigint()).toString();
/**
 * No se trazan a sí mismas, las de diagnóstico ni las que usa la ficha para pintarse: abrir la vista
 * (get_task) o consultar la traza (get_task_trace) no debe añadir spans a la traza que se está mirando.
 */
export const SKIP = new Set(['record_spans', 'connection_info', 'get_task', 'get_task_trace']);
const FLUSH_MS = 1500;
const MAX_BATCH = 50;
/** Tope de spans por POST (raíz + hijos), el mismo que acepta el panel: un lote mayor se rechazaría entero. */
export const MAX_POST = 200;
/** Lote máximo que se intenta enviar al cerrar el proceso (evita colgar la salida si el panel no responde). */
const SHUTDOWN_MS = 2000;
/** Inactividad sobre una historia tras la que la siguiente llamada abre un trace nuevo. */
export const TRACE_IDLE_MS = 30 * 60 * 1000;
/** Intentos por span antes de descartarlo y tope de spans en cola (la memoria no crece si el panel cae). */
export const MAX_TRIES = 3;
export const MAX_QUEUE = 1000;
const RETRY_MS = 5000;

export function traceEnabled(): boolean {
  return !['0', 'false', 'off', 'no'].includes(String(process.env.AGILEFORGE_TRACE ?? '1').trim().toLowerCase());
}

/**
 * Atributos según las convenciones semánticas OTel de GenAI (execute_tool / invoke_agent) y de MCP
 * (mcp.method.name, mcp.session.id). El agente (gen_ai.agent.id) lo pone el panel con la identidad
 * verificada por su clave, no lo que declare el cliente.
 */
export class ToolTracer {
  private readonly traces = new Map<string, TaskTrace>();
  private queue: Pending[] = [];
  /** Spans descartados (cola llena o sin éxito tras MAX_TRIES); se informa por stderr una vez. */
  dropped = 0;
  private timer: NodeJS.Timeout | null = null;
  private warned = false;
  /**
   * Sesión por defecto (transporte stdio: un proceso = una sesión del agente). Con HTTP cada sesión MCP
   * trae su propio id en extra.sessionId y tiene su propio trace por historia.
   */
  readonly sessionId = hex(16);

  constructor(
    private readonly c: WriteClient,
    private readonly roleKey?: string,
    private readonly now: () => number = Date.now,
    /** network.transport de la convención MCP: pipe (stdio) o tcp (HTTP). */
    private readonly transport: 'pipe' | 'tcp' = 'pipe',
  ) {}

  private traceFor(taskId: string, startNs: string, sessionId = this.sessionId): TaskTrace {
    const key = `${sessionId}\u0000${taskId}`;
    let t = this.traces.get(key);
    const ms = this.now();
    if (t && ms - t.lastMs > TRACE_IDLE_MS) {
      // El raíz anterior ya se envió con su fin; si quedaba pendiente, sale en el siguiente lote.
      if (t.dirty) this.closed.push(this.rootSpan(t));
      t = undefined;
    }
    if (!t) {
      t = { taskId, sessionId, traceId: hex(16), rootId: hex(8), startNs, endNs: startNs, errors: 0, dirty: true, lastMs: ms };
      this.traces.set(key, t);
    }
    t.lastMs = ms;
    return t;
  }

  /** Raíz de traces cerrados por inactividad que aún no se enviaron. */
  private closed: Span[] = [];

  traceIdFor(taskId: string, sessionId?: string): string {
    return this.traceFor(taskId, nowNs(), sessionId).traceId;
  }

  /**
   * Registra una llamada tools/call como span SERVER hijo del raíz invoke_agent.
   * requestId es el id JSON-RPC de la petición (jsonrpc.request.id); sessionId, el de la sesión MCP.
   */
  record(tool: string, taskId: string, startNs: string, isError: boolean, requestId?: string, sessionId?: string): void {
    const t = this.traceFor(taskId, startNs, sessionId || this.sessionId);
    const endNs = nowNs();
    if (BigInt(endNs) > BigInt(t.endNs)) t.endNs = endNs;
    if (isError) t.errors++;
    t.dirty = true;
    const spanId = hex(8);
    this.enqueue({
      trace_id: t.traceId,
      span_id: spanId,
      parent_span_id: t.rootId,
      name: `execute_tool ${tool}`.slice(0, 120),
      task_id: taskId,
      start_ns: startNs,
      end_ns: endNs,
      status: isError ? 'error' : 'ok',
      attributes: {
        'gen_ai.operation.name': 'execute_tool',
        'gen_ai.tool.name': tool,
        'gen_ai.tool.type': 'extension',
        'gen_ai.tool.call.id': (requestId || spanId).slice(0, 120),
        'mcp.method.name': 'tools/call',
        'mcp.session.id': t.sessionId,
        'network.transport': this.transport,
        ...(requestId ? { 'jsonrpc.request.id': requestId.slice(0, 120) } : {}),
        'agileforge.client': this.c.cfg.client,
        ...(isError ? { 'error.type': 'tool_error' } : {}),
      },
    });
    this.schedule();
  }

  private enqueue(span: Span, tries = 0): void {
    if (this.queue.length >= MAX_QUEUE) {
      this.dropped++;
      return;
    }
    this.queue.push({ span, tries });
  }

  private schedule(delay = FLUSH_MS): void {
    if (this.queue.length >= MAX_BATCH) {
      void this.flush();
    } else if (!this.timer) {
      this.timer = setTimeout(() => void this.flush(), delay);
      this.timer.unref?.();
    }
  }

  private rootSpan(t: TaskTrace): Span {
    t.dirty = false;
    const taskId = t.taskId;
    const agent = this.roleKey || 'agileforge';
    return {
      trace_id: t.traceId,
      span_id: t.rootId,
      name: `invoke_agent ${agent}`.slice(0, 120),
      task_id: taskId,
      start_ns: t.startNs,
      end_ns: t.endNs,
      status: t.errors > 0 ? 'error' : 'ok',
      attributes: {
        'gen_ai.operation.name': 'invoke_agent',
        'gen_ai.agent.name': agent,
        'gen_ai.conversation.id': t.sessionId,
        'mcp.session.id': t.sessionId,
        'agileforge.client': this.c.cfg.client,
        ...(t.errors > 0 ? { 'error.type': 'tool_error' } : {}),
      },
    };
  }

  /**
   * Spans raíz con su fin actualizado (el panel los sobrescribe por trace_id + span_id), como máximo `limit`:
   * los que no caben siguen sucios (o en `closed`) y salen en el siguiente lote.
   */
  private rootSpans(limit: number): Span[] {
    const out = this.closed.splice(0, limit);
    for (const t of this.traces.values()) {
      if (out.length >= limit) break;
      if (t.dirty) out.push(this.rootSpan(t));
    }
    return out;
  }

  private hasDirtyRoots(): boolean {
    if (this.closed.length) return true;
    for (const t of this.traces.values()) if (t.dirty) return true;
    return false;
  }

  async flush(final = false): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.pruneIdle();
    // El raíz va primero en el lote: el visor encuentra al padre antes que a sus hijos.
    // Raíz + hijos nunca pasan de MAX_POST: el panel rechaza el lote entero si se excede.
    const roots = this.rootSpans(MAX_POST - 1).map((span) => ({ span, tries: 0 }));
    const batch = [...roots, ...this.queue.splice(0, Math.min(MAX_BATCH, MAX_POST - roots.length))];
    if (batch.length === 0) return;
    try {
      await this.c.post('spans', { spans: batch.map((p) => p.span), role_key: this.roleKey });
    } catch (e) {
      // Un 4xx (lote inválido, historia de otro proyecto, sin permiso) no se arregla reintentando: se descarta.
      const status = e instanceof ApiError ? e.status : Number((e as any)?.status) || 0;
      if (status >= 400 && status < 500 && status !== 408 && status !== 429) {
        this.dropped += batch.length;
        if (!this.warned) {
          this.warned = true;
          process.stderr.write(`AgileForge MCP: el panel rechazó la traza (${(e as Error)?.message ?? e}); esos spans se descartan.\n`);
        }
        if (!final && (this.queue.length || this.hasDirtyRoots())) this.schedule();
        return;
      }
      // La traza nunca rompe el trabajo del agente: se reintenta cada span hasta MAX_TRIES y luego se descarta.
      if (!this.warned) {
        this.warned = true;
        process.stderr.write(`AgileForge MCP: no se pudo registrar la traza (${(e as Error)?.message ?? e}). Se reintenta en segundo plano.\n`);
      }
      const retry = batch.filter((p) => p.tries + 1 < MAX_TRIES);
      this.dropped += batch.length - retry.length;
      // Al reencolar, el raíz se vuelve a marcar sucio para que su fin no se pierda; el resto vuelve al frente en su orden.
      const requeue: Pending[] = [];
      for (const p of retry) {
        const t = p.span.parent_span_id === undefined ? this.findTrace(p.span) : undefined;
        if (t) t.dirty = true;
        else requeue.push({ span: p.span, tries: p.tries + 1 });
      }
      this.queue.unshift(...requeue);
      if (this.queue.length > MAX_QUEUE) this.dropped += this.queue.splice(MAX_QUEUE).length;
      // Los raíz no se reprograman solos: viajan de nuevo con el siguiente lote de hijos.
      if (!final && this.queue.length) this.schedule(RETRY_MS);
      return;
    }
    if (this.queue.length || this.hasDirtyRoots()) await this.flush(final);
  }

  /** Olvida los traces inactivos ya enviados: el mapa no crece sin límite en un proceso de larga vida. */
  private pruneIdle(): void {
    const ms = this.now();
    for (const [key, t] of this.traces) if (!t.dirty && ms - t.lastMs > TRACE_IDLE_MS) this.traces.delete(key);
  }

  /** Número de traces vivos en memoria (diagnóstico y tests). */
  get liveTraces(): number {
    return this.traces.size;
  }

  /** Trace vivo al que pertenece un span raíz (null si ya rotó: entonces se reintenta como span suelto). */
  private findTrace(span: Span): TaskTrace | undefined {
    for (const t of this.traces.values()) if (t.rootId === span.span_id && t.traceId === span.trace_id) return t;
    return undefined;
  }

  /** Vacía la cola al cerrar, sin esperar más de SHUTDOWN_MS. */
  async shutdown(): Promise<void> {
    await Promise.race([this.flush(true), new Promise<void>((r) => setTimeout(r, SHUTDOWN_MS).unref?.())]);
  }
}

/**
 * Vacía la traza al terminar el proceso: fin natural (beforeExit), cierre de stdin del transporte stdio
 * (el host cerró la sesión) y SIGTERM/SIGINT. En las señales se sale tras vaciar, como haría el proceso sin manejador.
 */
export function flushOnExit(tracer: ToolTracer, proc: NodeJS.Process = process): void {
  let done = false;
  const once = () => {
    if (done) return Promise.resolve();
    done = true;
    return tracer.shutdown();
  };
  proc.once('beforeExit', () => void once());
  proc.stdin?.once?.('end', () => void once());
  for (const sig of ['SIGTERM', 'SIGINT'] as const) {
    proc.once(sig, () => {
      void once().finally(() => proc.exit(sig === 'SIGINT' ? 130 : 143));
    });
  }
}

/**
 * Envuelve server.registerTool para trazar las herramientas cuyo argumento incluye task_id.
 * Devuelve el mismo servidor: las herramientas se registran igual que antes.
 */
export function instrumentTools(server: McpServer, tracer: ToolTracer): McpServer {
  const original = server.registerTool.bind(server) as (...args: any[]) => any;
  (server as any).registerTool = (name: string, config: unknown, handler: (...h: any[]) => any) => {
    if (SKIP.has(name) || typeof handler !== 'function') return original(name, config, handler);
    const wrapped = async (...args: any[]) => {
      const a = args[0];
      // Solo ids que pueden ser de una historia (como valida el panel): uno inválido no se traza.
      const raw = a && typeof a === 'object' && typeof a.task_id === 'string' ? a.task_id.trim() : '';
      const taskId = raw !== '' && raw.length <= 64 && /^[\w.-]+$/.test(raw) ? raw : null;
      if (!taskId) return handler(...args);
      const start = nowNs();
      // extra del SDK (segundo argumento del handler): id JSON-RPC de la petición y sesión MCP (HTTP).
      const extra = args[1];
      const requestId = extra && typeof extra === 'object' && (typeof extra.requestId === 'string' || typeof extra.requestId === 'number') ? String(extra.requestId) : undefined;
      const sessionId = extra && typeof extra === 'object' && typeof extra.sessionId === 'string' && extra.sessionId.trim() !== '' ? extra.sessionId.trim().slice(0, 120) : undefined;
      try {
        const res = await handler(...args);
        tracer.record(name, taskId, start, !!(res && typeof res === 'object' && (res as any).isError), requestId, sessionId);
        return res;
      } catch (e) {
        tracer.record(name, taskId, start, true, requestId, sessionId);
        throw e;
      }
    };
    return original(name, config, wrapped);
  };
  return server;
}
