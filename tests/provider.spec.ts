import { afterEach, expect, it, vi } from 'vitest';

Object.assign(process.env, { DATABASE_URL: 'postgresql://localhost/test', REDIS_URL: 'redis://localhost:6379', JWT_SECRET: 'a'.repeat(32), ENCRYPTION_KEY: '11'.repeat(32), WORKSPACE_ROOT: './workspaces' });

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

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

it('handles CRLF event boundaries split across network chunks', async () => {
  const { providerFor } = await import('../src/providers/registry.js');
  const frame = `data: ${JSON.stringify({ choices: [{ delta: { content: 'hello' } }] })}\r\n\r\n`;
  const bytes = new TextEncoder().encode(frame);
  const stream = new ReadableStream({ start(controller) { controller.enqueue(bytes.subarray(0, bytes.length - 3)); controller.enqueue(bytes.subarray(bytes.length - 3)); controller.close(); } });
  vi.stubGlobal('fetch', vi.fn(async () => new Response(stream)));
  const deltas: string[] = [];
  const result = await providerFor('openai', 'test').invoke({ model: 'test-model', messages: [{ role: 'user', content: 'Hi' }], tools: [], maxOutputTokens: 100,
    signal: new AbortController().signal, onDelta: async text => { deltas.push(text); } });
  expect(deltas).toEqual(['hello']);
  expect(result.content).toBe('hello');
});

it('groups parallel Anthropic tool results in one user turn', async () => {
  const { providerFor } = await import('../src/providers/registry.js');
  let sent: any;
  const stream = new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode('event: message_start\ndata: {"message":{"usage":{"input_tokens":5}}}\n\n')); controller.close(); } });
  vi.stubGlobal('fetch', vi.fn(async (_url, init) => { sent = JSON.parse(init.body); return new Response(stream); }));
  await providerFor('anthropic', 'test').invoke({ model: 'test-model', messages: [
    { role: 'system', content: 'Help' }, { role: 'user', content: 'Check both' },
    { role: 'assistant', content: '', toolCalls: [{ id: 'a', name: 'read_file', arguments: { path: 'a' } }, { id: 'b', name: 'read_file', arguments: { path: 'b' } }] },
    { role: 'tool', toolCallId: 'a', content: 'one' }, { role: 'tool', toolCallId: 'b', content: 'two' },
  ], tools: [], maxOutputTokens: 100, signal: new AbortController().signal, onDelta: async () => {} });
  expect(sent.messages).toHaveLength(3);
  expect(sent.messages[2].content).toHaveLength(2);
});

it('sends the Gemini key in a header during model discovery', async () => {
  const { providerFor } = await import('../src/providers/registry.js');
  const fetchMock = vi.fn(async () => Response.json({ models: [{ name: 'models/test-model' }] }));
  vi.stubGlobal('fetch', fetchMock);
  expect(await providerFor('gemini', 'secret-key').models()).toEqual(['test-model']);
  expect(String(fetchMock.mock.calls[0]![0])).not.toContain('secret-key');
  expect((fetchMock.mock.calls[0]![1] as RequestInit).headers).toMatchObject({ 'x-goog-api-key': 'secret-key' });
});
