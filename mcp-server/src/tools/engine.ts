/** Herramientas del motor web (IA local/API de la app). Solo con AGILEFORGE_ENGINE_TOOLS=on. */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { WriteClient } from '../client-write.js';
import { WRITE, fail, ok } from './util.js';

const ENGINE_TIMEOUT_MS = 120000;

function chatReply(res: any) {
  const msg = res?.messages?.[1];
  if (!msg) return ok(res);
  const actions = (msg.meta?.actions || []).map((a: any) => `${a.ok ? 'ok' : 'fallo'}: ${a.summary}`);
  return ok([`${msg.sender_name} (${msg.ai_model || 'sin motor'}): ${msg.text}`, ...(actions.length ? ['Acciones:', ...actions] : [])].join('\n'));
}

export function registerEngineTools(server: McpServer, c: WriteClient): void {
  server.registerTool('director_instruction', {
    description: 'Da una instrucción al Director del motor web de AgileForge (requiere motor de IA configurado en la app). Devuelve su respuesta y acciones.',
    inputSchema: { instruction: z.string().max(20000).min(3) },
    annotations: WRITE,
  }, async (a) => {
    try { return chatReply(await c.post('tasks.php', { action: 'director_instruction', instruction: a.instruction }, ENGINE_TIMEOUT_MS)); } catch (e) { return fail(e); }
  });

  server.registerTool('ask_agent', {
    description: 'Consulta a un rol mediante el motor de IA de la app (requiere motor configurado).',
    inputSchema: { role_id: z.string().max(20000).describe('Ej. project_manager, backend_architect'), message: z.string().max(20000).min(2) },
    annotations: WRITE,
  }, async (a) => {
    try { return chatReply(await c.post('tasks.php', { action: 'send_chat', target_role: a.role_id, message: a.message }, ENGINE_TIMEOUT_MS)); } catch (e) { return fail(e); }
  });
}
