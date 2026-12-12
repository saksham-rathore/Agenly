import { Prisma } from '@prisma/client';
import { db, executionQueue, publisher } from '../infra.js';

export async function emit(executionId: string, type: string, payload: Record<string, unknown>): Promise<void> {
  const event = await db.executionEvent.create({ data: { executionId, type, payload: payload as Prisma.InputJsonValue } });
  await publisher.publish(`execution:${executionId}`, JSON.stringify({ id: event.id.toString(), type, payload }));
}

export async function enqueueExecution(userId: string, agentId: string, input: string, automationId?: string, retryAttempt = 0, dispatchKey?: string) {
  const agent = await db.agent.findFirst({ where: { id: agentId, userId } });
  if (!agent) throw new Error('Agent not found');
  if (dispatchKey) {
    const existing = await db.execution.findUnique({ where: { dispatchKey } });
    if (existing) return existing;
  }
  let execution;
  try { execution = await db.execution.create({ data: { userId, agentId, input, automationId, retryAttempt, dispatchKey } }); }
  catch (error) {
    if (dispatchKey && error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return db.execution.findUniqueOrThrow({ where: { dispatchKey } });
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
