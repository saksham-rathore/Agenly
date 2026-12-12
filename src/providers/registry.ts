import type { ProviderAdapter, InvokeRequest, Message, ModelResult, ToolCall } from './types.js';
import { config } from '../config.js';

type Json = Record<string, any>;
const bases: Record<string, string> = {
  openai: 'https://api.openai.com/v1', openrouter: 'https://openrouter.ai/api/v1',
  groq: 'https://api.groq.com/openai/v1', deepseek: 'https://api.deepseek.com/v1',
  ollama: 'http://localhost:11434/v1',
};

function rateLimit(headers: Headers): Record<string, string> | undefined {
  const result: Record<string, string> = {};
  headers.forEach((value, key) => { if (/rate.?limit|quota|remaining/i.test(key)) result[key] = value; });
  return Object.keys(result).length ? result : undefined;
}

async function checked(response: Response): Promise<Response> {
  if (!response.ok) {
    const body = (await response.text()).slice(0, 1000);
    throw new Error(`Provider HTTP ${response.status}: ${body}`);
  }
  return response;
}

async function requestWithRetry(url: string | URL, init: RequestInit): Promise<Response> {
  for (let attempt = 0; attempt < 3; attempt++) {
    let response: Response;
    try {
      response = await fetch(url, { ...init, redirect: 'error' });
    } catch (error) {
      if (init.signal?.aborted || attempt === 2) throw error;
      await new Promise(resolve => setTimeout(resolve, 500 * 2 ** attempt));
      continue;
    }
    if (![429, 500, 502, 503, 504].includes(response.status) || attempt === 2) return checked(response);
    const retryAfter = Number(response.headers.get('retry-after'));
    await response.body?.cancel();
    const delay = Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(30_000, retryAfter * 1000) : 500 * 2 ** attempt;
    await new Promise((resolve, reject) => {
      const timer = setTimeout(resolve, delay);
      init.signal?.addEventListener('abort', () => { clearTimeout(timer); reject(init.signal?.reason); }, { once: true });
    });
  }
  throw new Error('Provider retries exhausted');
}

async function readSse(response: Response, onEvent: (name: string, data: Json) => Promise<void>): Promise<void> {
  if (!response.body) throw new Error('Provider returned no stream');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      buffer = buffer.replace(/\r\n/g, '\n');
      let boundary: number;
      while ((boundary = buffer.indexOf('\n\n')) >= 0) {
        const frame = buffer.slice(0, boundary); buffer = buffer.slice(boundary + 2);
        let name = 'message'; const data: string[] = [];
        for (const line of frame.split('\n')) {
          if (line.startsWith('event:')) name = line.slice(6).trim();
          if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
        }
        if (data.length && data.join('\n') !== '[DONE]') await onEvent(name, JSON.parse(data.join('\n')));
      }
    }
  } finally { reader.releaseLock(); }
}

class OpenAIAdapter implements ProviderAdapter {
  constructor(private baseUrl: string, private apiKey: string, private provider: string) {}
  private headers(): HeadersInit { return { Authorization: `Bearer ${this.apiKey}`, 'Content-Type': 'application/json' }; }
  async models(): Promise<string[]> {
    const url = this.provider === 'ollama' ? new URL('/api/tags', this.baseUrl) : new URL(`${this.baseUrl}/models`);
    const data: Json = await (await requestWithRetry(url, { headers: this.headers() })).json();
    return (this.provider === 'ollama' ? data.models : data.data ?? []).map((m: Json) => String(m.id ?? m.name));
  }
  async invoke(request: InvokeRequest): Promise<ModelResult> {
    const messages = request.messages.map((m) => m.role === 'tool'
      ? { role: 'tool', tool_call_id: m.toolCallId, content: m.content }
      : m.role === 'assistant' && m.toolCalls?.length
        ? { role: 'assistant', content: m.content || null, tool_calls: m.toolCalls.map(c => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.arguments) } })) }
        : { role: m.role, content: m.content });
    const body = { model: request.model, messages, stream: true, stream_options: { include_usage: true },
      ...(this.provider === 'openai' ? { max_completion_tokens: request.maxOutputTokens } : { max_tokens: request.maxOutputTokens }),
      tools: request.tools.length ? request.tools.map(t => ({ type: 'function', function: t })) : undefined };
    const response = await requestWithRetry(`${this.baseUrl}/chat/completions`, { method: 'POST', headers: this.headers(), body: JSON.stringify(body), signal: request.signal });
    let content = '', inputTokens = 0, outputTokens = 0;
    const calls = new Map<number, { id: string; name: string; args: string }>();
    await readSse(response, async (_event, data) => {
      if (data.usage) { inputTokens = data.usage.prompt_tokens ?? 0; outputTokens = data.usage.completion_tokens ?? 0; }
      const delta = data.choices?.[0]?.delta;
      if (delta?.content) { content += delta.content; await request.onDelta(delta.content); }
      for (const call of delta?.tool_calls ?? []) {
        const current = calls.get(call.index) ?? { id: '', name: '', args: '' };
        current.id += call.id ?? ''; current.name += call.function?.name ?? ''; current.args += call.function?.arguments ?? '';
        calls.set(call.index, current);
      }
    });
    return { content, inputTokens, outputTokens, rateLimit: rateLimit(response.headers), toolCalls: [...calls.values()].map(c => ({ id: c.id, name: c.name, arguments: JSON.parse(c.args || '{}') })) };
  }
}

class AnthropicAdapter implements ProviderAdapter {
  constructor(private key: string) {}
  private headers(): HeadersInit { return { 'x-api-key': this.key, 'anthropic-version': '2023-06-01', 'Content-Type': 'application/json' }; }
  async models(): Promise<string[]> {
    const data: Json = await (await requestWithRetry('https://api.anthropic.com/v1/models?limit=1000', { headers: this.headers() })).json();
    return (data.data ?? []).map((m: Json) => String(m.id));
  }
  async invoke(request: InvokeRequest): Promise<ModelResult> {
    const system = request.messages.filter(m => m.role === 'system').map(m => m.content).join('\n');
    const messages: Json[] = [];
    for (const m of request.messages.filter(m => m.role !== 'system')) {
      if (m.role === 'tool') {
        const result = { type: 'tool_result', tool_use_id: m.toolCallId, content: m.content };
        const previous = messages.at(-1);
        if (previous?.role === 'user' && Array.isArray(previous.content) && previous.content[0]?.type === 'tool_result') previous.content.push(result);
        else messages.push({ role: 'user', content: [result] });
      }
      else if (m.role === 'assistant' && m.toolCalls?.length) messages.push({ role: 'assistant', content: [...(m.content ? [{ type: 'text', text: m.content }] : []), ...m.toolCalls.map(c => ({ type: 'tool_use', id: c.id, name: c.name, input: c.arguments }))] });
      else messages.push({ role: m.role, content: m.content });
    }
    const body = { model: request.model, system, messages, stream: true, max_tokens: request.maxOutputTokens,
      tools: request.tools.map(t => ({ name: t.name, description: t.description, input_schema: t.parameters })) };
    const response = await requestWithRetry('https://api.anthropic.com/v1/messages', { method: 'POST', headers: this.headers(), body: JSON.stringify(body), signal: request.signal });
    let content = '', inputTokens = 0, outputTokens = 0;
    const blocks = new Map<number, { id: string; name: string; json: string }>();
    await readSse(response, async (event, data) => {
      if (event === 'message_start') inputTokens = data.message?.usage?.input_tokens ?? 0;
      if (event === 'message_delta') outputTokens = data.usage?.output_tokens ?? outputTokens;
      if (event === 'content_block_start' && data.content_block?.type === 'tool_use') blocks.set(data.index, { id: data.content_block.id, name: data.content_block.name, json: '' });
      if (event === 'content_block_delta' && data.delta?.type === 'text_delta') { content += data.delta.text; await request.onDelta(data.delta.text); }
      if (event === 'content_block_delta' && data.delta?.type === 'input_json_delta') { const block = blocks.get(data.index); if (block) block.json += data.delta.partial_json; }
    });
    return { content, inputTokens, outputTokens, rateLimit: rateLimit(response.headers), toolCalls: [...blocks.values()].map(b => ({ id: b.id, name: b.name, arguments: JSON.parse(b.json || '{}') })) };
  }
}

class GeminiAdapter implements ProviderAdapter {
  constructor(private key: string) {}
  async models(): Promise<string[]> {
    const data: Json = await (await requestWithRetry('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000',
      { headers: { 'x-goog-api-key': this.key } })).json();
    return (data.models ?? []).map((m: Json) => String(m.name).replace(/^models\//, ''));
  }
  async invoke(request: InvokeRequest): Promise<ModelResult> {
    const system = request.messages.filter(m => m.role === 'system').map(m => m.content).join('\n');
    const callNames = new Map(request.messages.flatMap(m => m.toolCalls ?? []).map(c => [c.id, c.name]));
    const contents: Json[] = [];
    for (const m of request.messages.filter(m => m.role !== 'system')) {
      if (m.role === 'tool') {
        const part = { functionResponse: { name: callNames.get(m.toolCallId ?? '') ?? m.toolCallId, response: { result: m.content } } };
        const previous = contents.at(-1);
        if (previous?.role === 'user' && previous.parts?.[0]?.functionResponse) previous.parts.push(part);
        else contents.push({ role: 'user', parts: [part] });
      } else if (m.role === 'assistant' && m.toolCalls?.length) contents.push({ role: 'model', parts: [...(m.content ? [{ text: m.content }] : []), ...m.toolCalls.map(c => ({ functionCall: { name: c.name, args: c.arguments } }))] });
      else contents.push({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] });
    }
    const body = { systemInstruction: { parts: [{ text: system }] }, contents, generationConfig: { maxOutputTokens: request.maxOutputTokens },
      tools: request.tools.length ? [{ functionDeclarations: request.tools.map(t => ({ name: t.name, description: t.description, parameters: t.parameters })) }] : undefined };
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(request.model)}:streamGenerateContent?alt=sse`;
    const response = await requestWithRetry(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': this.key }, body: JSON.stringify(body), signal: request.signal });
    let content = '', inputTokens = 0, outputTokens = 0; const toolCalls: ToolCall[] = [];
    await readSse(response, async (_event, data) => {
      for (const part of data.candidates?.[0]?.content?.parts ?? []) {
        if (part.text) { content += part.text; await request.onDelta(part.text); }
        if (part.functionCall) toolCalls.push({ id: `${part.functionCall.name}-${toolCalls.length}`, name: part.functionCall.name, arguments: part.functionCall.args ?? {} });
      }
      inputTokens = data.usageMetadata?.promptTokenCount ?? inputTokens; outputTokens = data.usageMetadata?.candidatesTokenCount ?? outputTokens;
    });
    return { content, toolCalls, inputTokens, outputTokens, rateLimit: rateLimit(response.headers) };
  }
}

export function providerFor(provider: string, apiKey: string, baseUrl?: string | null): ProviderAdapter {
  if (provider === 'anthropic') return new AnthropicAdapter(apiKey);
  if (provider === 'gemini') return new GeminiAdapter(apiKey);
  if (provider === 'custom' && !baseUrl) throw new Error('Custom provider requires baseUrl');
  if (!(provider in bases) && provider !== 'custom') throw new Error(`Unsupported provider: ${provider}`);
  const url = ((provider === 'custom' || provider === 'ollama' ? baseUrl : undefined) ?? bases[provider]!).replace(/\/$/, '');
  if (!/^https:\/\//.test(url) && provider !== 'ollama') throw new Error('Provider baseUrl must use HTTPS');
  const endpoint = new URL(url);
  const allowed = config.CUSTOM_PROVIDER_ALLOWED_HOSTS.split(',').map(host => host.trim());
  if (provider === 'ollama' && endpoint.protocol !== 'https:' && !(endpoint.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname))) {
    throw new Error('Remote Ollama endpoint must use HTTPS');
  }
  if ((provider === 'custom' || provider === 'ollama' && baseUrl && !['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname)) && !allowed.includes(endpoint.hostname)) {
    throw new Error('Custom provider host is not allowed');
  }
  return new OpenAIAdapter(url, apiKey, provider);
}
