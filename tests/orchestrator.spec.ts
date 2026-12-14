import { beforeEach, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  row: { id: 'run-1', userId: 'user-1', agentId: 'agent-1', threadId: null as string | null, createdAt: new Date(), input: 'Inspect the file', messages: [] as unknown[], iteration: 0, cancelRequested: false, status: 'QUEUED',
    agent: { id: 'agent-1', systemPrompt: 'Be helpful', model: 'model-1', enabledTools: ['read_file'], maxIterations: 5, maxOutputTokens: 100,
      tokenBudget: 1000, timeoutSeconds: 30, inputPricePerMillion: null, outputPricePerMillion: null,
      credential: { provider: 'openai', encryptedKey: 'encrypted', baseUrl: null } } },
  invoke: vi.fn(), tool: vi.fn(), emit: vi.fn(), usage: vi.fn(), history: vi.fn(),
}));

vi.mock('../src/infra.js', () => ({ db: {
  $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn({ $queryRaw: vi.fn(), execution: { count: async () => 0, updateMany: async ({ data }: { data: Record<string, unknown> }) => { Object.assign(state.row, data); return { count: 1 }; } } }),
  execution: {
    findMany: state.history,
    updateMany: vi.fn(async ({ data }: { data: Record<string, unknown> }) => { Object.assign(state.row, data); return { count: 1 }; }),
    findUniqueOrThrow: vi.fn(async () => state.row),
    findUnique: vi.fn(async () => ({ cancelRequested: state.row.cancelRequested })),
    update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => { Object.assign(state.row, data); return state.row; }),
  },
  usageRecord: { aggregate: vi.fn(async () => ({ _sum: { inputTokens: 0, outputTokens: 0 } })), create: state.usage },
} }));
vi.mock('../src/security.js', () => ({ decrypt: () => 'key' }));
vi.mock('../src/providers/registry.js', () => ({ providerFor: () => ({ invoke: state.invoke }) }));
vi.mock('../src/tools/registry.js', () => ({ definitions: () => [], parallelSafe: () => true, executeTool: state.tool }));
vi.mock('../src/execution/service.js', () => ({ emit: state.emit }));
vi.mock('../src/threads/workspace.js', () => ({ threadWorkspace: async () => undefined }));

beforeEach(() => {
  vi.clearAllMocks(); state.invoke.mockReset();
  Object.assign(state.row, { threadId: null, messages: [], iteration: 0, status: 'QUEUED', cancelRequested: false, startedAt: null });
});

it('invokes the model again after a tool result and persists completion', async () => {
  state.invoke.mockResolvedValueOnce({ content: '', toolCalls: [{ id: 'call-1', name: 'read_file', arguments: { path: 'a.txt' } }], inputTokens: 10, outputTokens: 5 })
    .mockResolvedValueOnce({ content: 'The file says hello.', toolCalls: [], inputTokens: 12, outputTokens: 7 });
  state.tool.mockResolvedValue('hello');
  const { AgentOrchestrator } = await import('../src/execution/orchestrator.js');
  await new AgentOrchestrator().run('run-1');
  expect(state.invoke).toHaveBeenCalledTimes(2);
  expect(state.invoke.mock.calls[1]![0].messages).toContainEqual({ role: 'tool', toolCallId: 'call-1', content: 'hello' });
  expect(state.row.status).toBe('COMPLETED');
  expect(state.row.iteration).toBe(2);
  expect(state.usage).toHaveBeenCalledTimes(2);
  expect(state.emit).toHaveBeenCalledWith('run-1', 'completed', { output: 'The file says hello.' });
});

it('loads only earlier user-owned thread turns before invoking the model', async () => {
  state.row.threadId = 'thread-1';
  state.history.mockResolvedValue([{ id: 'previous', input: 'Remember this', output: 'I remember', messages: [] }]);
  state.invoke.mockResolvedValue({ content: 'Done', toolCalls: [], inputTokens: 10, outputTokens: 5 });
  const { AgentOrchestrator } = await import('../src/execution/orchestrator.js');
  await new AgentOrchestrator().run('run-1');
  expect(state.history).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ userId: 'user-1', threadId: 'thread-1' }) }));
  expect(state.invoke.mock.calls[0]![0].messages.slice(0, 4)).toEqual([
    { role: 'system', content: 'Be helpful' }, { role: 'user', content: 'Remember this' }, { role: 'assistant', content: 'I remember' }, { role: 'user', content: 'Inspect the file' },
  ]);
  expect(state.row.status).toBe('COMPLETED');
});
