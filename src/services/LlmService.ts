import type { TaskService } from './TaskService.js';
import { DomainError } from '../domain/types.js';

export type LlmProvider = 'anthropic' | 'google' | 'openai' | 'deepseek' | 'ollama';

export interface LlmResult {
  provider: LlmProvider;
  model: string;
  text: string;
  input_tokens: number;
  output_tokens: number;
}

export class LlmService {
  constructor(private readonly tasks: TaskService) {}

  public async detectLocalAi(): Promise<{ available: boolean; runtime: string; models: string[]; url: string }> {
    const url = (process.env.AGILEFORGE_OLLAMA_URL || 'http://127.0.0.1:11434').replace(/\/+$/, '');
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 1500);
      const r = await fetch(`${url}/api/tags`, { signal: ctrl.signal });
      clearTimeout(t);
      if (!r.ok) return { available: false, runtime: 'ollama', models: [], url };
      const j = (await r.json()) as { models?: { name: string }[] };
      return { available: true, runtime: 'ollama', models: (j.models || []).map((m) => m.name), url };
    } catch {
      return { available: false, runtime: 'ollama', models: [], url };
    }
  }

  public async resolveProvider(): Promise<{ provider: LlmProvider; model: string; apiKey?: string; baseUrl?: string } | null> {
    if (process.env.ANTHROPIC_API_KEY) {
      return { provider: 'anthropic', model: process.env.AGILEFORGE_ANTHROPIC_MODEL || 'claude-sonnet-4-6', apiKey: process.env.ANTHROPIC_API_KEY };
    }
    if (process.env.GEMINI_API_KEY) {
      return { provider: 'google', model: process.env.AGILEFORGE_GEMINI_MODEL || 'gemini-2.5-flash', apiKey: process.env.GEMINI_API_KEY };
    }
    if (process.env.OPENAI_API_KEY) {
      return { provider: 'openai', model: process.env.AGILEFORGE_OPENAI_MODEL || 'gpt-4o-mini', apiKey: process.env.OPENAI_API_KEY };
    }
    if (process.env.DEEPSEEK_API_KEY) {
      return { provider: 'deepseek', model: process.env.AGILEFORGE_DEEPSEEK_MODEL || 'deepseek-chat', apiKey: process.env.DEEPSEEK_API_KEY };
    }
    const local = await this.detectLocalAi();
    if (local.available && local.models.length) {
      return { provider: 'ollama', model: process.env.AGILEFORGE_OLLAMA_MODEL || local.models[0], baseUrl: local.url };
    }
    return null;
  }

  public async complete(systemPrompt: string, userPrompt: string, roleKey = 'director', taskId?: string): Promise<LlmResult> {
    const target = await this.resolveProvider();
    if (!target) {
      throw new DomainError('No hay ningún motor de IA configurado (.env sin claves API y Ollama local no disponible).', 409);
    }

    let result: LlmResult;
    if (target.provider === 'anthropic') {
      const r = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-api-key': target.apiKey!,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: target.model,
          max_tokens: 2048,
          system: systemPrompt,
          messages: [{ role: 'user', content: userPrompt }],
        }),
      });
      if (!r.ok) throw new DomainError(`Anthropic error (${r.status})`, 502);
      const j = (await r.json()) as any;
      result = {
        provider: 'anthropic',
        model: target.model,
        text: (j.content || []).map((b: any) => b.text || '').join('\n').trim(),
        input_tokens: j.usage?.input_tokens || 0,
        output_tokens: j.usage?.output_tokens || 0,
      };
    } else if (target.provider === 'google') {
      const r = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(target.model)}:generateContent?key=${encodeURIComponent(target.apiKey!)}`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemPrompt }] },
            contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
          }),
        }
      );
      if (!r.ok) throw new DomainError(`Gemini error (${r.status})`, 502);
      const j = (await r.json()) as any;
      result = {
        provider: 'google',
        model: target.model,
        text: (j.candidates?.[0]?.content?.parts || []).map((p: any) => p.text || '').join('\n').trim(),
        input_tokens: j.usageMetadata?.promptTokenCount || 0,
        output_tokens: j.usageMetadata?.candidatesTokenCount || 0,
      };
    } else if (target.provider === 'ollama') {
      const r = await fetch(`${target.baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model: target.model,
          stream: false,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
      });
      if (!r.ok) throw new DomainError(`Ollama error (${r.status})`, 502);
      const j = (await r.json()) as any;
      result = {
        provider: 'ollama',
        model: target.model,
        text: String(j.message?.content || '').trim(),
        input_tokens: j.prompt_eval_count || 0,
        output_tokens: j.eval_count || 0,
      };
    } else {
      const url = target.provider === 'deepseek' ? 'https://api.deepseek.com/chat/completions' : 'https://api.openai.com/v1/chat/completions';
      const r = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${target.apiKey}` },
        body: JSON.stringify({
          model: target.model,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
      });
      if (!r.ok) throw new DomainError(`${target.provider} error (${r.status})`, 502);
      const j = (await r.json()) as any;
      result = {
        provider: target.provider,
        model: target.model,
        text: String(j.choices?.[0]?.message?.content || '').trim(),
        input_tokens: j.usage?.prompt_tokens || 0,
        output_tokens: j.usage?.completion_tokens || 0,
      };
    }

    this.tasks.reportUsage({
      provider: result.provider,
      model: result.model,
      role_key: roleKey,
      task_id: taskId,
      input_tokens: result.input_tokens,
      output_tokens: result.output_tokens,
    });

    return result;
  }
}
