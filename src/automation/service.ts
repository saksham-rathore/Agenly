import { automationQueue, db } from '../infra.js';
import { config } from '../config.js';
import { enqueueExecution } from '../execution/service.js';
import { createHash } from 'node:crypto';
import type { Automation } from '@prisma/client';
import { nextCronRun } from './schedule.js';
import { threadTitle } from '../threads/context.js';
export { nextCronRun } from './schedule.js';

export function validateNotificationUrl(raw?: string | null): string | undefined {
  if (!raw) return undefined;
  const url = new URL(raw);
  const allowed = config.NOTIFICATION_ALLOWED_HOSTS.split(',').map(v => v.trim()).filter(Boolean);
  if (url.protocol !== 'https:' || !allowed.includes(url.hostname)) throw new Error('Notification host is not allowed');
  return url.toString();
}

async function removePendingOneTimeJob(id: string, runAt?: Date | null): Promise<void> {
  for (const key of [`once-${id}`, ...(runAt ? [`once-${id}-${runAt.getTime()}`] : [])]) {
    const existing = await automationQueue.getJob(key);
    if (existing && ['delayed', 'waiting', 'completed', 'failed'].includes(await existing.getState())) await existing.remove();
  }
}

export async function syncAutomation(id: string, userId?: string, previous?: Automation): Promise<void> {
  const automation = await db.automation.findFirstOrThrow({ where: { id, userId } });
  if (previous && previous.runAt?.getTime() !== automation.runAt?.getTime()) await removePendingOneTimeJob(id, previous.runAt);
  if (automation.status !== 'ACTIVE') {
    await automationQueue.removeJobScheduler(id);
    await removePendingOneTimeJob(id, automation.runAt);
    await db.automation.update({ where: { id, userId: automation.userId }, data: { nextRunAt: null } });
    return;
  }
  if (automation.cron) {
    await removePendingOneTimeJob(id, automation.runAt);
    const nextRunAt = nextCronRun(automation.cron, automation.timezone);
    await automationQueue.upsertJobScheduler(id, { pattern: automation.cron, tz: automation.timezone },
      { name: 'dispatch', data: { automationId: id, userId: automation.userId }, opts: { attempts: 3, backoff: { type: 'exponential', delay: 5000 } } });
    await db.automation.update({ where: { id, userId: automation.userId }, data: { nextRunAt } });
  } else if (automation.runAt) {
    await automationQueue.removeJobScheduler(id);
    const jobId = `once-${id}-${automation.runAt.getTime()}`;
    if (await automationQueue.getJob(jobId)) return;
    await removePendingOneTimeJob(id);
    await automationQueue.add('dispatch', { automationId: id, userId: automation.userId, scheduleRunAt: automation.runAt.toISOString() }, { jobId, delay: Math.max(0, automation.runAt.getTime() - Date.now()), attempts: 3, backoff: { type: 'exponential', delay: 5000 } });
    await db.automation.update({ where: { id, userId: automation.userId }, data: { nextRunAt: automation.runAt } });
  }
}

export async function reconcileAutomations(): Promise<void> {
  const active = await db.automation.findMany({ where: { status: 'ACTIVE' }, select: { id: true, userId: true } });
  for (const automation of active) await syncAutomation(automation.id, automation.userId);
}

export async function dispatchAutomation(id: string, dispatchId: string, options: { userId?: string; manual?: boolean; scheduleRunAt?: string } = {}) {
  const automation = await db.automation.findFirstOrThrow({ where: { id, userId: options.userId } });
  if (!options.manual && automation.status !== 'ACTIVE') return;
  if (!options.manual && options.scheduleRunAt && options.scheduleRunAt !== automation.runAt?.toISOString()) return;
  if (!options.manual && !automation.cron && automation.runAt && automation.runAt.getTime() > Date.now() + 1000) return;
  const agent = await db.agent.findFirstOrThrow({ where: { id: automation.agentId, userId: automation.userId } });
  const projectId = automation.projectId ?? agent.defaultProjectId;
  const key = automation.threadMode === 'SAME_THREAD' ? `${id}:${projectId ?? ''}` : `${id}:${dispatchId}`;
  const threadId = `auto-${createHash('sha256').update(`${automation.userId}:${key}`).digest('hex').slice(0, 40)}`;
  await db.thread.upsert({ where: { id: threadId, userId: automation.userId }, create: { id: threadId, userId: automation.userId, projectId, agentId: agent.id, automationId: id, title: threadTitle(automation.prompt) }, update: { archivedAt: null, agentId: agent.id } });
  const execution = await enqueueExecution(automation.userId, automation.agentId, automation.prompt, automation.id, 0, `${id}:${dispatchId}`, threadId);
  await db.automation.update({ where: { id, userId: automation.userId }, data: { lastRunAt: new Date(),
    ...(!options.manual ? { nextRunAt: automation.cron ? nextCronRun(automation.cron, automation.timezone) : null,
      ...(!automation.cron ? { status: 'PAUSED' as const } : {}) } : {}) } });
  return execution;
}

export async function notifyCompletion(automationId: string, executionId: string, status: string): Promise<void> {
  const automation = await db.automation.findUnique({ where: { id: automationId } });
  if (!automation?.notifyUrl) return;
  validateNotificationUrl(automation.notifyUrl);
  const response = await fetch(automation.notifyUrl, { method: 'POST', redirect: 'error', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ automationId, executionId, status }), signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error(`Notification HTTP ${response.status}`);
}
