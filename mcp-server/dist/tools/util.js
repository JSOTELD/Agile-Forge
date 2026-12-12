export function ok(data) {
    const text = typeof data === 'string' ? data : JSON.stringify(data);
    if (data !== null && typeof data === 'object' && !Array.isArray(data)) {
        return { content: [{ type: 'text', text }], structuredContent: data };
    }
    return { content: [{ type: 'text', text }] };
}
export function fail(err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { content: [{ type: 'text', text: `Error: ${msg}` }], isError: true };
}
/** Ejecuta y devuelve JSON compacto + structuredContent; cualquier excepción pasa a isError con mensaje accionable. */
export async function run(fn, strip = []) {
    try {
        const data = await fn();
        if (data && typeof data === 'object' && !Array.isArray(data)) {
            for (const k of strip)
                delete data[k];
        }
        return ok(data);
    }
    catch (e) {
        return fail(e);
    }
}
export const READ_ONLY = { readOnlyHint: true, idempotentHint: true, openWorldHint: false };
export const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
/** Escritura que borra o reemplaza estado (memoria, sprint activo, proyecto activo): el cliente debe pedir confirmación. */
export const WRITE_DESTRUCTIVE = { readOnlyHint: false, destructiveHint: true, openWorldHint: false };
export const WRITE_IDEMPOTENT = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false };
