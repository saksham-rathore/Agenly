import { afterEach, expect, it, vi } from 'vitest';

Object.assign(process.env, { DATABASE_URL: 'postgresql://localhost/test', REDIS_URL: 'redis://localhost:6379', JWT_SECRET: 'a'.repeat(32), ENCRYPTION_KEY: '11'.repeat(32), WORKSPACE_ROOT: './workspaces' });

afterEach(() => vi.restoreAllMocks());

it('streams text, assembles fragmented tool calls, and captures usage', async () => {
  const { providerFor } = await import('../src/providers/registry.js');
  const frames = [
    { choices: [{ delta: { content: 'Checking ' } }] },
    { choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_1', function: { name: 'read_file', arguments: '{"path":' } }] } }] },
    { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '"a.txt"}' } }] } }] },
    { choices: [], usage: { prompt_tokens: 12, completion_tokens: 8 } },
  ];
  const stream = new ReadableStream({ start(controller) { for (const frame of frames) controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(frame)}\n\n`)); controller.close(); } });
  vi.stubGlobal('fetch', vi.fn(async () => new Response(stream, { headers: { 'Content-Type': 'text/event-stream', 'x-ratelimit-remaining-requests': '9' } })));
  const deltas: string[] = [];
  const result = await providerFor('openai', 'test').invoke({ model: 'test-model', messages: [{ role: 'user', content: 'read a.txt' }], tools: [], maxOutputTokens: 100,
    signal: new AbortController().signal, onDelta: async text => { deltas.push(text); } });
  expect(deltas).toEqual(['Checking ']);
  expect(result.toolCalls).toEqual([{ id: 'call_1', name: 'read_file', arguments: { path: 'a.txt' } }]);
  expect(result.inputTokens).toBe(12);
  expect(result.outputTokens).toBe(8);
  expect(result.rateLimit?.['x-ratelimit-remaining-requests']).toBe('9');
});

it('rejects insecure custom provider endpoints', async () => {
  const { providerFor } = await import('../src/providers/registry.js');
  expect(() => providerFor('custom', 'test', 'http://example.com/v1')).toThrow('HTTPS');
});
