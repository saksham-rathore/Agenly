import type { Message } from '../providers/types.js';

type Turn = { id: string; input: string; output: string | null; messages: unknown };

// Checkpoints include seeded history. Only the last user turn belongs to this execution.
export function executionMessages(execution: Turn): Message[] {
  const saved = Array.isArray(execution.messages) ? execution.messages as Message[] : [];
  let start = -1;
  for (let i = saved.length - 1; i >= 0; i--) if (saved[i]?.role === 'user') { start = i; break; }
  const turn: Message[] = start >= 0 ? saved.slice(start).map(message => ({ ...message })) : [{ role: 'user', content: execution.input }];
  if (start < 0 && execution.output !== null) turn.push({ role: 'assistant', content: execution.output });
  return turn.filter(message => message.role !== 'system');
}

export function seedThreadContext(systemPrompt: string, input: string, previous: Turn[]): Message[] {
  const messages: Message[] = [{ role: 'system', content: systemPrompt }];
  for (const execution of previous) {
    const turn = executionMessages(execution);
    const resolved = new Set(turn.filter(message => message.role === 'tool').map(message => message.toolCallId));
    for (const message of turn) {
      // Provider tool-call identifiers are not necessarily unique across invocations.
      messages.push({ ...message,
        ...(message.toolCallId ? { toolCallId: `${execution.id}:${message.toolCallId}` } : {}),
        ...(message.toolCalls ? { toolCalls: message.toolCalls.map(call => ({ ...call, id: `${execution.id}:${call.id}` })) } : {}) });
      if (message.toolCalls?.length) {
        for (const call of message.toolCalls) if (!resolved.has(call.id)) messages.push({ role: 'tool', toolCallId: `${execution.id}:${call.id}`, content: 'Previous tool execution was interrupted; side effects are unknown.' });
      }
    }
  }
  messages.push({ role: 'user', content: input });
  return messages;
}

export function threadTitle(input: string): string {
  const text = input.replace(/\s+/g, ' ').trim();
  return text.length > 80 ? `${text.slice(0, 77)}...` : text || 'New thread';
}
