import { Worker } from 'bullmq';
import { randomUUID } from 'node:crypto';
import pino from 'pino';
import { config } from '../config.js';
import { db, redis, executionQueue, automationQueue } from '../infra.js';
import { AgentOrchestrator } from '../execution/orchestrator.js';
import { dispatchAutomation, notifyCompletion, reconcileAutomations } from '../automation/service.js';
import { enqueueExecution } from '../execution/service.js';
import { processProject } from '../projects/service.js';

const orchestrator = new AgentOrchestrator();
const log = pino();
const connection = { connection: redis, concurrency: 8 };
const executions = new Worker('executions', async job => {
  const executionId = String(job.data.executionId);
  await orchestrator.run(executionId);
  const execution = await db.execution.findUniqueOrThrow({ where: { id: executionId }, include: { automation: true } });
  if (!['COMPLETED', 'FAILED', 'CANCELLED'].includes(execution.status)) return;
  if (execution.automation) {
    if (execution.status === 'FAILED' && execution.retryAttempt < execution.automation.retryLimit) {
      await enqueueExecution(execution.userId, execution.agentId, execution.input, execution.automation.id, execution.retryAttempt + 1, `retry:${execution.id}`);
    } else {
      await automationQueue.add('notify', { automationId: execution.automation.id, executionId: execution.id, status: execution.status },
        { jobId: `notify-${execution.id}`, attempts: 3, backoff: { type: 'exponential', delay: 5000 }, removeOnComplete: 1000 });
    }
  }
}, connection);
const automations = new Worker('automations', async job => {
  if (job.name === 'notify') return notifyCompletion(String(job.data.automationId), String(job.data.executionId), String(job.data.status));
  return dispatchAutomation(String(job.data.automationId), job.id ?? String(job.timestamp));
}, connection);
const projects = new Worker('projects', async job => {
  if (!['clone', 'sync'].includes(job.name)) throw new Error('Invalid project job');
  await processProject(String(job.data.userId), String(job.data.projectId), job.name as 'clone' | 'sync');
}, { connection: redis, concurrency: 2 });

for (const worker of [executions, automations, projects]) worker.on('error', error => log.error({ error }, 'Worker error'));
await reconcileAutomations();
// Recover jobs whose worker died after the lease expired. BullMQ normally retries stalled jobs;
// this scan also covers a queue acknowledgement lost while PostgreSQL remained RUNNING.
async function recover(): Promise<void> {
  const queued = await db.execution.findMany({ where: { status: 'QUEUED', createdAt: { lt: new Date(Date.now() - 30_000) } }, select: { id: true }, take: 100 });
  for (const row of queued) await executionQueue.add('run', { executionId: row.id }, { jobId: `queued-${row.id}-${randomUUID()}`, removeOnComplete: 1000 });
  const expired = await db.execution.findMany({ where: { status: 'RUNNING', leaseExpiresAt: { lt: new Date() } }, select: { id: true }, take: 100 });
  for (const row of expired) await executionQueue.add('run', { executionId: row.id }, { jobId: `recover-${row.id}-${randomUUID()}`, removeOnComplete: 1000 });
}
await recover();
const recovery = setInterval(() => { void recover().catch(error => log.error({ error }, 'Recovery scan failed')); }, 30_000);
log.info({ workspace: config.WORKSPACE_ROOT }, 'Workers started');

const stop = async () => { clearInterval(recovery); await Promise.all([executions.close(), automations.close(), projects.close()]); await db.$disconnect(); await redis.quit(); process.exit(0); };
process.on('SIGTERM', stop); process.on('SIGINT', stop);
