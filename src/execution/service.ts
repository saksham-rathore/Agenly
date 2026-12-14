import { Prisma } from '@prisma/client';
import { db, executionQueue, publisher } from '../infra.js';
import { threadTitle } from '../threads/context.js';

export async function emit(executionId: string, type: string, payload: Record<string, unknown>): Promise<void> {
  const event = await db.executionEvent.create({ data: { executionId, type, payload: payload as Prisma.InputJsonValue } });
  await publisher.publish(`execution:${executionId}`, JSON.stringify({ id: event.id.toString(), type, payload }));
}

export async function enqueueExecution(userId: string, agentId: string, input: string, automationId?: string, retryAttempt = 0, dispatchKey?: string, threadId?: string) {
  const agent = await db.agent.findFirst({ where: { id: agentId, userId } });
  if (!agent) throw new Error('Agent not found');
  if (dispatchKey) {
    const existing = await db.execution.findFirst({ where: { dispatchKey, userId } });
    if (existing) return existing;
  }
  let execution;
  try {
    const data = { userId, agentId, input, automationId, retryAttempt, dispatchKey, threadId };
    execution = threadId ? await db.$transaction(async tx => {
      const thread = await tx.thread.findFirst({ where: { id: threadId, userId } });
      if (!thread || thread.archivedAt && !automationId) throw new Error('Active thread not found');
      if (thread.projectId) {
        await tx.$queryRaw`SELECT "id" FROM "Project" WHERE "id" = ${thread.projectId} AND "userId" = ${userId} FOR UPDATE`;
        if (!await tx.project.findFirst({ where: { id: thread.projectId, userId, status: 'READY' } })) throw new Error('Ready project not found');
      }
      await tx.$queryRaw`SELECT "id" FROM "Thread" WHERE "id" = ${threadId} AND "userId" = ${userId} FOR UPDATE`;
      if (await tx.execution.count({ where: { userId, threadId } }) === 0 && thread.title === 'New thread') {
        await tx.thread.updateMany({ where: { id: threadId, userId }, data: { title: threadTitle(input) } });
      } else await tx.thread.updateMany({ where: { id: threadId, userId }, data: { updatedAt: new Date() } });
      return tx.execution.create({ data });
    }) : await db.execution.create({ data });
  }
  catch (error) {
    if (dispatchKey && error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return db.execution.findFirstOrThrow({ where: { dispatchKey, userId } });
    }
    throw error;
  }
  await emit(execution.id, 'queued', { agentId, automationId });
  try {
    await executionQueue.add('run', { executionId: execution.id }, { jobId: execution.id, attempts: 1, removeOnComplete: 1000, removeOnFail: 1000 });
  } catch (error) {
    await db.execution.update({ where: { id: execution.id }, data: { status: 'FAILED', error: 'Queue unavailable', finishedAt: new Date() } });
    await emit(execution.id, 'failed', { error: 'Queue unavailable' });
    throw error;
  }
  return execution;
}

export async function requestCancellation(userId: string, executionId: string) {
  const execution = await db.execution.findFirst({ where: { id: executionId, userId } });
  if (!execution) throw new Error('Execution not found');
  if (['COMPLETED', 'FAILED', 'CANCELLED'].includes(execution.status)) return execution;
  const updated = await db.execution.update({ where: { id: executionId }, data: { cancelRequested: true } });
  await emit(executionId, 'cancel_requested', {});
  return updated;
}
