import { db, automationQueue } from '../infra.js';
import { enqueueExecution } from '../execution/service.js';

export async function completeScheduledExecution(executionId: string) {
  const execution = await db.execution.findUniqueOrThrow({ where: { id: executionId }, include: { automation: true } });
  if (!execution.automation || !['COMPLETED', 'FAILED', 'CANCELLED'].includes(execution.status)) return;
  // retryLimit counts retries after the initial attempt (0 disables retries).
  if (execution.status === 'FAILED' && execution.retryAttempt < execution.automation.retryLimit) {
    await enqueueExecution(execution.userId, execution.agentId, execution.input, execution.automation.id, execution.retryAttempt + 1, `retry:${execution.id}`, execution.threadId ?? undefined);
  } else await automationQueue.add('notify', { automationId: execution.automation.id, executionId: execution.id, status: execution.status },
    { jobId: `notify-${execution.id}`, attempts: 3, backoff: { type: 'exponential', delay: 5000 }, removeOnComplete: 1000 });
}
