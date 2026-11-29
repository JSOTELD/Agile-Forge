import crypto from 'node:crypto';
import type { AgileDatabase } from '../db/database.js';
import { DomainError } from '../domain/types.js';
import type { BoardExtrasService } from './BoardExtrasService.js';
import type { EventBus } from './EventBus.js';
import type { LlmService } from './LlmService.js';
import type { RoleRegistry } from './RoleRegistry.js';
import type { StandardsCatalog } from './StandardsCatalog.js';
import type { TaskService } from './TaskService.js';

export class DirectorService {
  constructor(
    private readonly adb: AgileDatabase,
    private readonly tasks: TaskService,
    private readonly extras: BoardExtrasService,
    private readonly roles: RoleRegistry,
    private readonly standards: StandardsCatalog,
    private readonly llm: LlmService,
    private readonly bus: EventBus
  ) {}

  private saveMessage(role: string, name: string, avatar: string, text: string, provider?: string, model?: string, meta?: unknown) {
    const pid = this.tasks.getActiveProject().id;
    const id = `MSG-${crypto.randomUUID().slice(0, 8)}`;
    this.adb.db
      .prepare('INSERT INTO chat_messages (id, project_id, sender_role, sender_name, avatar, text, ai_provider, ai_model, meta_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, pid, role, name, avatar, text, provider || null, model || null, meta ? JSON.stringify(meta) : null);
    this.bus.emit('chat_message', { project_id: pid, payload: { id, sender_role: role, sender_name: name } });
    return { id, sender_role: role, sender_name: name, avatar, text, ai_provider: provider || null, ai_model: model || null, meta: meta || null };
  }

  public listMessages(limit = 30) {
    const pid = this.tasks.getActiveProject().id;
    const rows = this.adb.db
      .prepare('SELECT * FROM chat_messages WHERE project_id = ? ORDER BY created_at DESC LIMIT ?')
      .all(pid, Math.max(1, Math.min(100, limit))) as any[];
    return { messages: rows.reverse().map((r) => ({ ...r, meta: r.meta_json ? JSON.parse(r.meta_json) : null })) };
  }

  public async runInstruction(instruction: string) {
    const text = instruction.trim();
    if (text.length < 3) throw new DomainError('La instrucción es demasiado corta', 422);
    const userMsg = this.saveMessage('user', 'Product Owner', '👤', text);

    const overview = this.tasks.getOverview();
    const memories = this.extras.listMemories({ limit: 8 }).memories;
    const gov = this.standards.get('gov-cobit-iso38500');
    const systemPrompt = [
      'Eres el Director General de AgileForge v4. Responde en el idioma del usuario de forma concisa y accionable.',
      'Estructura tu respuesta en: Decisión / Qué hice / Siguientes pasos / Riesgos.',
      gov ? `Principios de gobernanza:\n${gov.content.slice(0, 600)}` : '',
    ].join('\n\n');
    const userPrompt = `Estado actual del tablero:\n${JSON.stringify({ project: overview.project.name, sprint: overview.sprint?.name, counts: overview.counts, tasks: overview.tasks.slice(0, 15), memories: memories.slice(0, 5) })}\n\nInstrucción:\n${text}`;

    const reply = await this.llm.complete(systemPrompt, userPrompt, 'director');
    const dir = this.roles.get('director');
    const dirMsg = this.saveMessage('director', dir?.name || 'Director General', dir?.avatar || '👑', reply.text, reply.provider, reply.model);
    return { messages: [userMsg, dirMsg] };
  }

  public async askAgent(roleId: string, message: string) {
    const role = this.roles.get(roleId.trim());
    if (!role) throw new DomainError(`El rol '${roleId}' no existe`, 422);
    const text = message.trim();
    if (text.length < 2) throw new DomainError('El mensaje es demasiado corto', 422);

    const userMsg = this.saveMessage('user', 'Product Owner', '👤', `@${role.id}: ${text}`);
    const memories = this.extras.listMemories({ role: role.id, limit: 5 }).memories;
    const systemPrompt = [
      `Eres ${role.name} (${role.alias}) en AgileForge v4. Especialidad: ${role.specialty}.`,
      `Capacidades: ${role.capabilities.join(', ') || 'solo lectura'}.`,
      role.standards.length ? `Estándares de referencia: ${role.standards.join(', ')}.` : '',
      memories.length ? `Memorias activas: ${JSON.stringify(memories)}` : '',
    ].filter(Boolean).join('\n');

    const reply = await this.llm.complete(systemPrompt, text, role.id);
    const agentMsg = this.saveMessage(role.id, role.name, role.avatar, reply.text, reply.provider, reply.model);
    return { messages: [userMsg, agentMsg] };
  }
}
