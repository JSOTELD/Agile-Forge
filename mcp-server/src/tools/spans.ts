/**
 * Traza OTel GenAI por historia: cada llamada a una herramienta con task_id se registra como span
 * (gen_ai.operation.name = execute_tool) hijo de un span raíz invoke_agent, en el panel (POST spans).
 * Un trace_id por historia y sesión: tras TRACE_IDLE_MS sin llamadas sobre la historia empieza un trace nuevo
 * (el raíz invoke_agent no abarca horas de inactividad). Envío por lotes, sin bloquear la respuesta de la
 * herramienta y con reintento acotado si el panel no responde. AGILEFORGE_TRACE=0 lo desactiva.
 */
import { randomBytes } from 'node:crypto';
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
type TaskTrace = { traceId: string; rootId: string; startNs: string; endNs: string; errors: number; dirty: boolean; lastMs: number };
type Pending = { span: Span; tries: number };

const hex = (bytes: number) => randomBytes(bytes).toString('hex');
const nowNs = () => (BigInt(Date.now()) * 1_000_000n).toString();
/** No se trazan a sí mismas ni las de solo diagnóstico. */
const SKIP = new Set(['record_spans', 'connection_info']);
const FLUSH_MS = 1500;
const MAX_BATCH = 50;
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
  /** Identificador de esta sesión MCP (un proceso del servidor = una sesión del agente). */
  readonly sessionId = hex(16);

  constructor(
    private readonly c: WriteClient,
    private readonly roleKey?: string,
    private readonly now: () => number = Date.now,
  ) {}

  private traceFor(taskId: string, startNs: string): TaskTrace {
    let t = this.traces.get(taskId);
    const ms = this.now();
    if (t && ms - t.lastMs > TRACE_IDLE_MS) {
      // El raíz anterior ya se envió con su fin; si quedaba pendiente, sale en el siguiente lote.
      if (t.dirty) this.closed.push(this.rootSpan(taskId, t));
      t = undefined;
    }
    if (!t) {
      t = { traceId: hex(16), rootId: hex(8), startNs, endNs: startNs, errors: 0, dirty: true, lastMs: ms };
      this.traces.set(taskId, t);
    }
    t.lastMs = ms;
    return t;
  }

  /** Raíz de traces cerrados por inactividad que aún no se enviaron. */
  private closed: Span[] = [];

  traceIdFor(taskId: string): string {
    return this.traceFor(taskId, nowNs()).traceId;
  }

  record(tool: string, taskId: string, startNs: string, isError: boolean, callId?: string): void {
    const t = this.traceFor(taskId, startNs);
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
        'gen_ai.tool.call.id': (callId || spanId).slice(0, 120),
        'mcp.method.name': 'tools/call',
        'mcp.session.id': this.sessionId,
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

  private rootSpan(taskId: string, t: TaskTrace): Span {
    t.dirty = false;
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
        'gen_ai.conversation.id': this.sessionId,
        'mcp.session.id': this.sessionId,
        'agileforge.client': this.c.cfg.client,
        ...(t.errors > 0 ? { 'error.type': 'tool_error' } : {}),
      },
    };
  }

  /** Spans raíz con su fin actualizado (el panel los sobrescribe por trace_id + span_id). */
  private rootSpans(): Span[] {
    const out = this.closed.splice(0);
    for (const [taskId, t] of this.traces) {
      if (t.dirty) out.push(this.rootSpan(taskId, t));
    }
    return out;
  }

  async flush(final = false): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    // El raíz va primero en el lote: el visor encuentra al padre antes que a sus hijos.
    const roots = this.rootSpans().map((span) => ({ span, tries: 0 }));
    const batch = [...roots, ...this.queue.splice(0, MAX_BATCH)];
    if (batch.length === 0) return;
    try {
      await this.c.post('spans', { spans: batch.map((p) => p.span), role_key: this.roleKey });
    } catch (e) {
      // La traza nunca rompe el trabajo del agente: se reintenta cada span hasta MAX_TRIES y luego se descarta.
      if (!this.warned) {
        this.warned = true;
        process.stderr.write(`AgileForge MCP: no se pudo registrar la traza (${(e as Error)?.message ?? e}). Se reintenta en segundo plano.\n`);
      }
      const retry = batch.filter((p) => p.tries + 1 < MAX_TRIES);
      this.dropped += batch.length - retry.length;
      // Al reencolar, el raíz se vuelve a marcar sucio para que su fin no se pierda.
      for (const p of retry) {
        const t = p.span.parent_span_id === undefined ? this.traces.get(p.span.task_id) : undefined;
        if (t && t.rootId === p.span.span_id) t.dirty = true;
        else this.queue.unshift({ span: p.span, tries: p.tries + 1 });
      }
      if (this.queue.length > MAX_QUEUE) this.dropped += this.queue.splice(MAX_QUEUE).length;
      // Los raíz no se reprograman solos: viajan de nuevo con el siguiente lote de hijos.
      if (!final && this.queue.length) this.schedule(RETRY_MS);
      return;
    }
    if (this.queue.length) await this.flush(final);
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
      const taskId = a && typeof a === 'object' && typeof a.task_id === 'string' && a.task_id.trim() !== '' ? a.task_id.trim() : null;
      if (!taskId) return handler(...args);
      const start = nowNs();
      // requestId del SDK (segundo argumento del handler): enlaza el span con la petición JSON-RPC.
      const extra = args[1];
      const callId = extra && typeof extra === 'object' && (typeof extra.requestId === 'string' || typeof extra.requestId === 'number') ? String(extra.requestId) : undefined;
      try {
        const res = await handler(...args);
        tracer.record(name, taskId, start, !!(res && typeof res === 'object' && (res as any).isError), callId);
        return res;
      } catch (e) {
        tracer.record(name, taskId, start, true, callId);
        throw e;
      }
    };
    return original(name, config, wrapped);
  };
  return server;
}
