import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { db } from '../infra.js';
import { decrypt } from '../security.js';
import { providerFor } from '../providers/registry.js';
import type { Message, ToolCall } from '../providers/types.js';
import { definitions, executeTool, parallelSafe } from '../tools/registry.js';
import { emit } from './service.js';
import { seedThreadContext } from '../threads/context.js';

const LEASE_MS = 30_000;
class Cancelled extends Error {}

export class AgentOrchestrator {
  async run(executionId: string): Promise<void> {
    const owner = randomUUID();
    const pending = await db.execution.findUniqueOrThrow({ where: { id: executionId } });
    const claim = { where: { id: executionId, userId: pending.userId, status: { in: ['QUEUED', 'RUNNING'] as Array<'QUEUED' | 'RUNNING'> }, OR: [{ leaseExpiresAt: null }, { leaseExpiresAt: { lt: new Date() } }] },
      data: { status: 'RUNNING' as const, leaseOwner: owner, leaseExpiresAt: new Date(Date.now() + LEASE_MS) } };
    const claimed = pending.threadId ? await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT "id" FROM "Thread" WHERE "id" = ${pending.threadId} AND "userId" = ${pending.userId} FOR UPDATE`;
      const earlier = await tx.execution.count({ where: { userId: pending.userId, threadId: pending.threadId, id: { not: executionId }, status: { in: ['QUEUED', 'RUNNING'] },
        OR: [{ status: 'RUNNING' }, { createdAt: { lt: pending.createdAt } }, { createdAt: pending.createdAt, id: { lt: executionId } }] } });
      return earlier ? { count: 0 } : tx.execution.updateMany(claim);
    }) : await db.execution.updateMany(claim);
    if (!claimed.count) return;
    let messages: Message[] = [];
    const controller = new AbortController();
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    try {
      const execution = await db.execution.findUniqueOrThrow({ where: { id: executionId }, include: { agent: { include: { credential: true } } } });
      const agent = execution.agent;
      messages = execution.messages as Message[];
      if (!messages.length) {
        if (execution.threadId) {
          const previous = await db.execution.findMany({ where: { userId: execution.userId, threadId: execution.threadId,
            OR: [{ createdAt: { lt: execution.createdAt } }, { createdAt: execution.createdAt, id: { lt: execution.id } }], status: { in: ['COMPLETED', 'FAILED', 'CANCELLED'] } },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 100, select: { id: true, input: true, output: true, messages: true } });
          messages = seedThreadContext(agent.systemPrompt, execution.input, previous.reverse());
        } else messages = [{ role: 'system', content: agent.systemPrompt }, { role: 'user', content: execution.input }];
      }
      let iteration = execution.iteration;
      const startedAt = execution.startedAt ?? new Date();
      if (!execution.startedAt) await db.execution.updateMany({ where: { id: executionId, leaseOwner: owner }, data: { startedAt } });
      const deadline = startedAt.getTime() + agent.timeoutSeconds * 1000;
      const provider = providerFor(agent.credential.provider, decrypt(agent.credential.encryptedKey), agent.credential.baseUrl);
      heartbeat = setInterval(async () => {
      try {
        const row = await db.execution.findUnique({ where: { id: executionId }, select: { cancelRequested: true } });
        if (row?.cancelRequested || Date.now() > deadline) controller.abort();
        const renewed = await db.execution.updateMany({ where: { id: executionId, leaseOwner: owner }, data: { leaseExpiresAt: new Date(Date.now() + LEASE_MS) } });
        if (!renewed.count) controller.abort();
      } catch { controller.abort(); }
      }, 5000);
      const workspace = execution.threadId ? await (await import('../threads/workspace.js')).threadWorkspace(execution.userId, execution.threadId) : undefined;
      await emit(executionId, 'started', { resumed: iteration > 0 });
      while (iteration < agent.maxIterations) {
        if (controller.signal.aborted || Date.now() > deadline) throw new Cancelled('Execution cancelled or timed out');
        const state = await db.execution.findUniqueOrThrow({ where: { id: executionId }, select: { cancelRequested: true } });
        if (state.cancelRequested) throw new Cancelled('Execution cancelled');
        // A checkpoint containing an assistant tool call but missing results means the worker died mid-tool.
        const last = messages.at(-1);
        if (last?.role === 'assistant' && last.toolCalls?.length) {
          for (const call of last.toolCalls) messages.push({ role: 'tool', toolCallId: call.id, content: 'Tool execution was interrupted; side effects are unknown. Inspect state before continuing.' });
          await this.checkpoint(executionId, owner, messages, iteration);
        }
        const used = await db.usageRecord.aggregate({ where: { executionId }, _sum: { inputTokens: true, outputTokens: true } });
        const consumed = (used._sum.inputTokens ?? 0) + (used._sum.outputTokens ?? 0);
        if (consumed >= agent.tokenBudget) throw new Error('Token budget exceeded');
        // Keep the system message and recent complete turns. Budget also caps the next output.
        const maxChars = Math.max(4000, Math.floor((agent.tokenBudget - consumed) * 3));
        let context = [...messages];
        while (JSON.stringify(context).length > maxChars && context.length > 3) {
          const removed = context.splice(1, 1)[0];
          if (removed?.role === 'assistant' && removed.toolCalls?.length) {
            const ids = new Set(removed.toolCalls.map(call => call.id));
            context = context.filter(m => m.role !== 'tool' || !ids.has(m.toolCallId ?? ''));
          }
        }
        const result = await provider.invoke({ model: agent.model, messages: context, tools: definitions(agent.enabledTools),
          maxOutputTokens: Math.min(agent.maxOutputTokens, agent.tokenBudget - consumed), signal: controller.signal,
          onDelta: async text => emit(executionId, 'text_delta', { text }) });
        const cost = agent.inputPricePerMillion && agent.outputPricePerMillion
          ? result.inputTokens * Number(agent.inputPricePerMillion) / 1_000_000 + result.outputTokens * Number(agent.outputPricePerMillion) / 1_000_000 : undefined;
        await db.usageRecord.create({ data: { executionId, provider: agent.credential.provider, model: agent.model, inputTokens: result.inputTokens,
          outputTokens: result.outputTokens, costUsd: cost, rateLimit: result.rateLimit as Prisma.InputJsonValue | undefined } });
        messages.push({ role: 'assistant', content: result.content, toolCalls: result.toolCalls });
        iteration++;
        await this.checkpoint(executionId, owner, messages, iteration);
        await emit(executionId, 'model_response', { iteration, toolCalls: result.toolCalls.map(c => ({ id: c.id, name: c.name })), usage: { inputTokens: result.inputTokens, outputTokens: result.outputTokens, costUsd: cost, rateLimit: result.rateLimit } });
        if (!result.toolCalls.length) {
          const completed = await db.execution.updateMany({ where: { id: executionId, leaseOwner: owner, status: 'RUNNING' },
            data: { status: 'COMPLETED', output: result.content, finishedAt: new Date(), leaseOwner: null, leaseExpiresAt: null } });
          if (!completed.count) throw new Cancelled('Execution lease lost');
          await emit(executionId, 'completed', { output: result.content });
          return;
        }
        const runTool = async (call: ToolCall): Promise<Message> => {
          await emit(executionId, 'tool_started', { id: call.id, name: call.name, arguments: call.arguments });
          try {
            const output = await executeTool(call, agent.enabledTools, { userId: execution.userId, agentId: agent.id, executionId, signal: controller.signal, workspace });
            await emit(executionId, 'tool_completed', { id: call.id, output: output.slice(0, 2000) });
            return { role: 'tool', toolCallId: call.id, content: output.slice(0, 200_000) };
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            await emit(executionId, 'tool_failed', { id: call.id, error: message });
            return { role: 'tool', toolCallId: call.id, content: `Tool error: ${message}` };
          }
        };
        const results = parallelSafe(result.toolCalls) ? await Promise.all(result.toolCalls.map(runTool)) : [];
        if (!parallelSafe(result.toolCalls)) for (const call of result.toolCalls) results.push(await runTool(call));
        messages.push(...results);
        await this.checkpoint(executionId, owner, messages, iteration);
      }
      throw new Error('Maximum iterations reached');
    } catch (error) {
      const cancelled = error instanceof Cancelled || controller.signal.aborted;
      const message = error instanceof Error ? error.message : String(error);
      const updated = await db.execution.updateMany({ where: { id: executionId, leaseOwner: owner, status: 'RUNNING' }, data: { status: cancelled ? 'CANCELLED' : 'FAILED', error: message,
        messages: messages as unknown as Prisma.InputJsonValue, finishedAt: new Date(), leaseOwner: null, leaseExpiresAt: null } });
      if (updated.count) await emit(executionId, cancelled ? 'cancelled' : 'failed', { error: message });
    } finally { if (heartbeat) clearInterval(heartbeat); }
  }

  private async checkpoint(executionId: string, owner: string, messages: Message[], iteration: number): Promise<void> {
    const updated = await db.execution.updateMany({ where: { id: executionId, leaseOwner: owner, status: 'RUNNING' },
      data: { messages: messages as unknown as Prisma.InputJsonValue, iteration } });
    if (!updated.count) throw new Cancelled('Execution lease lost');
  }
}
