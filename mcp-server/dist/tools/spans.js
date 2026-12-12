/**
 * Traza OTel GenAI por historia: cada llamada a una herramienta con task_id se registra como span
 * (gen_ai.operation.name = execute_tool) en el panel (POST spans). Un trace_id por historia y proceso,
 * envío por lotes y sin bloquear la respuesta de la herramienta. AGILEFORGE_TRACE=0 lo desactiva.
 */
import { randomBytes } from 'node:crypto';
const hex = (bytes) => randomBytes(bytes).toString('hex');
const nowNs = () => (BigInt(Date.now()) * 1000000n).toString();
/** No se trazan a sí mismas ni las de solo diagnóstico. */
const SKIP = new Set(['record_spans', 'connection_info']);
const FLUSH_MS = 1500;
const MAX_BATCH = 50;
export function traceEnabled() {
    return !['0', 'false', 'off', 'no'].includes(String(process.env.AGILEFORGE_TRACE ?? '1').trim().toLowerCase());
}
export class ToolTracer {
    c;
    roleKey;
    traces = new Map();
    queue = [];
    timer = null;
    warned = false;
    constructor(c, roleKey) {
        this.c = c;
        this.roleKey = roleKey;
    }
    traceIdFor(taskId) {
        let t = this.traces.get(taskId);
        if (!t) {
            t = hex(16);
            this.traces.set(taskId, t);
        }
        return t;
    }
    record(tool, taskId, startNs, isError) {
        this.queue.push({
            trace_id: this.traceIdFor(taskId),
            span_id: hex(8),
            name: `execute_tool ${tool}`.slice(0, 120),
            task_id: taskId,
            start_ns: startNs,
            end_ns: nowNs(),
            status: isError ? 'error' : 'ok',
            attributes: {
                'gen_ai.operation.name': 'execute_tool',
                'gen_ai.tool.name': tool,
                'gen_ai.system': 'mcp',
                'agileforge.client': this.c.cfg.client,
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
    async flush() {
        if (this.timer) {
            clearTimeout(this.timer);
            this.timer = null;
        }
        const batch = this.queue.splice(0, MAX_BATCH);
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
            void this.flush();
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
