import { expect, it } from 'vitest';
import { executionMessages, seedThreadContext, threadTitle } from '../src/threads/context.js';

it('seeds earlier turns once, replaces the system prompt, and appends the new input', () => {
  const first = { id: '1', input: 'Hello', output: 'Hi', messages: [{ role: 'system', content: 'old prompt' }, { role: 'user', content: 'Hello' }, { role: 'assistant', content: 'Hi' }] };
  const second = { id: '2', input: 'More', output: 'Details', messages: [...first.messages, { role: 'user', content: 'More' }, { role: 'assistant', content: 'Details' }] };
  const seeded = seedThreadContext('new prompt', 'Continue', [first, second]);
  expect(seeded.map(message => message.content)).toEqual(['new prompt', 'Hello', 'Hi', 'More', 'Details', 'Continue']);
  expect(executionMessages(second)).toHaveLength(2);
});

it('preserves complete tool turns and closes interrupted calls without replaying tools', () => {
  const seeded = seedThreadContext('system', 'next', [{ id: 'run', input: 'task', output: null, messages: [
    { role: 'user', content: 'task' },
    { role: 'assistant', content: '', toolCalls: [{ id: 'a', name: 'read_file', arguments: {} }, { id: 'b', name: 'shell', arguments: {} }] },
    { role: 'tool', toolCallId: 'a', content: 'file contents' },
  ] }]);
  expect(seeded.filter(message => message.role === 'tool')).toEqual([
    { role: 'tool', toolCallId: 'run:b', content: 'Previous tool execution was interrupted; side effects are unknown.' },
    { role: 'tool', toolCallId: 'run:a', content: 'file contents' },
  ]);
  expect(seeded[2]?.toolCalls?.map(call => call.id)).toEqual(['run:a', 'run:b']);
});

it('retains messages for runs without a checkpoint and creates bounded titles', () => {
  expect(executionMessages({ id: '1', input: 'task', output: 'done', messages: [] })).toEqual([{ role: 'user', content: 'task' }, { role: 'assistant', content: 'done' }]);
  expect(threadTitle('  Review\n the code  ')).toBe('Review the code');
  expect(threadTitle('x'.repeat(200))).toHaveLength(80);
});
