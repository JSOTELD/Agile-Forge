/** Herramientas del motor web (IA local/API de la app). Solo con AGILEFORGE_ENGINE_TOOLS=on. */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { ApiError } from '../client.js';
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
    description: 'Consulta a un rol mediante el motor de IA de la app. Si la app no tiene motor configurado, devuelve la ficha del rol para que respondas tú en su nombre.',
    inputSchema: { role_id: z.string().max(20000).describe('Ej. project_manager, backend_architect'), message: z.string().max(20000).min(2) },
    annotations: WRITE,
  }, async (a) => {
    try {
      return chatReply(await c.post('tasks.php', { action: 'send_chat', target_role: a.role_id, message: a.message }, ENGINE_TIMEOUT_MS));
    } catch (e) {
      if (!(e instanceof ApiError) || e.code !== 'no_engine') return fail(e);
      try {
        return ok(roleFallback(a.role_id, a.message, await c.get(`roles/${encodeURIComponent(a.role_id)}/brief`)));
      } catch (e2) {
        return fail(e2);
      }
    }
  });
}

/** Sin motor en la app: el agente que llama (p. ej. Claude Code) responde en el rol con su ficha oficial. */
export function roleFallback(roleId: string, message: string, brief: unknown): string {
  return [
    `La app no tiene motor de IA configurado, así que ${roleId} no puede responder por sí mismo.`,
    'Responde tú en su nombre siguiendo su ficha oficial. Si es una reunión, registra la respuesta con add_meeting_turn.',
    '',
    `Pregunta: ${message}`,
    '',
    'Ficha del rol:',
    typeof brief === 'string' ? brief : JSON.stringify(brief, null, 2),
  ].join('\n');
}
