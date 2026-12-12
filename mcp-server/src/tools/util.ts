export type ToolResult = {
  content: { type: 'text'; text: string }[];
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
};

export function ok(data: unknown): ToolResult {
  const text = typeof data === 'string' ? data : JSON.stringify(data);
  if (data !== null && typeof data === 'object' && !Array.isArray(data)) {
    return { content: [{ type: 'text', text }], structuredContent: data as Record<string, unknown> };
  }
  return { content: [{ type: 'text', text }] };
}

export function fail(err: unknown): ToolResult {
  const msg = err instanceof Error ? err.message : String(err);
  return { content: [{ type: 'text', text: `Error: ${msg}` }], isError: true };
}

/** Ejecuta y devuelve JSON compacto + structuredContent; cualquier excepción pasa a isError con mensaje accionable. */
export async function run(fn: () => Promise<unknown>, strip: string[] = []): Promise<ToolResult> {
  try {
    const data: any = await fn();
    if (data && typeof data === 'object' && !Array.isArray(data)) {
      for (const k of strip) delete data[k];
    }
    return ok(data);
  } catch (e) {
    return fail(e);
  }
}

export const READ_ONLY = { readOnlyHint: true, idempotentHint: true, openWorldHint: false } as const;
export const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false } as const;
/** Escritura que borra o reemplaza estado (memoria, sprint activo, proyecto activo): el cliente debe pedir confirmación. */
export const WRITE_DESTRUCTIVE = { readOnlyHint: false, destructiveHint: true, openWorldHint: false } as const;
export const WRITE_IDEMPOTENT = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
