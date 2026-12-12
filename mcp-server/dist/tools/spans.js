/**
 * Traza OTel GenAI por historia: cada llamada a una herramienta con task_id se registra como span
 * (gen_ai.operation.name = execute_tool) hijo de un span raíz invoke_agent, en el panel (POST spans).
 * Un trace_id por historia y proceso,
 * envío por lotes y sin bloquear la respuesta de la herramienta. AGILEFORGE_TRACE=0 lo desactiva.
 */
import { randomBytes } from 'node:crypto';
const hex = (bytes) => randomBytes(bytes).toString('hex');
const nowNs = () => (BigInt(Date.now()) * 1000000n).toString();
/** No se trazan a sí mismas ni las de solo diagnóstico. */
const SKIP = new Set(['record_spans', 'connection_info']);
const FLUSH_MS = 1500;
const MAX_BATCH = 50;
/** Lote máximo que se intenta enviar al cerrar el proceso (evita colgar la salida si el panel no responde). */
const SHUTDOWN_MS = 2000;
export function traceEnabled() {
    return !['0', 'false', 'off', 'no'].includes(String(process.env.AGILEFORGE_TRACE ?? '1').trim().toLowerCase());
}
/**
 * Atributos según las convenciones semánticas OTel de GenAI (execute_tool / invoke_agent) y de MCP
 * (mcp.method.name, mcp.session.id). El agente (gen_ai.agent.id) lo pone el panel con la identidad
 * verificada por su clave, no lo que declare el cliente.
 */
export class ToolTracer {
    c;
    roleKey;
    traces = new Map();
    queue = [];
    timer = null;
    warned = false;
    /** Identificador de esta sesión MCP (un proceso del servidor = una sesión del agente). */
    sessionId = hex(16);
    constructor(c, roleKey) {
        this.c = c;
        this.roleKey = roleKey;
    }
    traceFor(taskId, startNs) {
        let t = this.traces.get(taskId);
        if (!t) {
            t = { traceId: hex(16), rootId: hex(8), startNs, endNs: startNs, errors: 0, dirty: true };
            this.traces.set(taskId, t);
        }
        return t;
    }
    traceIdFor(taskId) {
        return this.traceFor(taskId, nowNs()).traceId;
    }
    record(tool, taskId, startNs, isError) {
        const t = this.traceFor(taskId, startNs);
        const endNs = nowNs();
        if (BigInt(endNs) > BigInt(t.endNs))
            t.endNs = endNs;
        if (isError)
            t.errors++;
        t.dirty = true;
        this.queue.push({
            trace_id: t.traceId,
            span_id: hex(8),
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
                'mcp.method.name': 'tools/call',
                'mcp.session.id': this.sessionId,
                'agileforge.client': this.c.cfg.client,
                ...(isError ? { 'error.type': 'tool_error' } : {}),
            },
        });
        if (this.queue.length >= MAX_BATCH) {
            void this.flush();
        }
        else if (!this.timer) {
            this.timer = setTimeout(() => void this.flush(), FLUSH_MS);
            this.timer.unref?.();
        }
    }
    /** Spans raíz con su fin actualizado (el panel los sobrescribe por trace_id + span_id). */
    rootSpans() {
        const out = [];
        for (const [taskId, t] of this.traces) {
            if (!t.dirty)
                continue;
            t.dirty = false;
            out.push({
                trace_id: t.traceId,
                span_id: t.rootId,
                name: 'invoke_agent agileforge',
                task_id: taskId,
                start_ns: t.startNs,
                end_ns: t.endNs,
                status: t.errors > 0 ? 'error' : 'ok',
                attributes: {
                    'gen_ai.operation.name': 'invoke_agent',
                    'gen_ai.agent.name': this.roleKey || 'agileforge',
                    'gen_ai.conversation.id': this.sessionId,
                    'mcp.session.id': this.sessionId,
                    'agileforge.client': this.c.cfg.client,
                },
            });
        }
        return out;
    }
    async flush() {
        if (this.timer) {
            clearTimeout(this.timer);
            this.timer = null;
        }
        // El raíz va primero en el lote: el visor encuentra al padre antes que a sus hijos.
        const batch = [...this.rootSpans(), ...this.queue.splice(0, MAX_BATCH)];
        if (batch.length === 0)
            return;
        try {
            await this.c.post('spans', { spans: batch, role_key: this.roleKey });
        }
        catch (e) {
            // La traza nunca rompe el trabajo del agente: se avisa una vez por stderr y se descarta el lote.
            if (!this.warned) {
                this.warned = true;
                process.stderr.write(`AgileForge MCP: no se pudo registrar la traza (${e?.message ?? e}). Se sigue sin traza.\n`);
            }
        }
        if (this.queue.length)
            await this.flush();
    }
    /** Vacía la cola al cerrar, sin esperar más de SHUTDOWN_MS. */
    async shutdown() {
        await Promise.race([this.flush(), new Promise((r) => setTimeout(r, SHUTDOWN_MS).unref?.())]);
    }
}
/**
 * Vacía la traza al terminar el proceso: fin natural (beforeExit), cierre de stdin del transporte stdio
 * (el host cerró la sesión) y SIGTERM/SIGINT. En las señales se sale tras vaciar, como haría el proceso sin manejador.
 */
export function flushOnExit(tracer, proc = process) {
    let done = false;
    const once = () => {
        if (done)
            return Promise.resolve();
        done = true;
        return tracer.shutdown();
    };
    proc.once('beforeExit', () => void once());
    proc.stdin?.once?.('end', () => void once());
    for (const sig of ['SIGTERM', 'SIGINT']) {
        proc.once(sig, () => {
            void once().finally(() => proc.exit(sig === 'SIGINT' ? 130 : 143));
        });
    }
}
/**
 * Envuelve server.registerTool para trazar las herramientas cuyo argumento incluye task_id.
 * Devuelve el mismo servidor: las herramientas se registran igual que antes.
 */
export function instrumentTools(server, tracer) {
    const original = server.registerTool.bind(server);
    server.registerTool = (name, config, handler) => {
        if (SKIP.has(name) || typeof handler !== 'function')
            return original(name, config, handler);
        const wrapped = async (...args) => {
            const a = args[0];
            const taskId = a && typeof a === 'object' && typeof a.task_id === 'string' && a.task_id.trim() !== '' ? a.task_id.trim() : null;
            if (!taskId)
                return handler(...args);
            const start = nowNs();
            try {
                const res = await handler(...args);
                tracer.record(name, taskId, start, !!(res && typeof res === 'object' && res.isError));
                return res;
            }
            catch (e) {
                tracer.record(name, taskId, start, true);
                throw e;
            }
        };
        return original(name, config, wrapped);
    };
    return server;
}
