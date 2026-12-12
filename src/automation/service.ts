import { automationQueue, db } from '../infra.js';
import { config } from '../config.js';
import { enqueueExecution } from '../execution/service.js';
import cronParser from 'cron-parser';

export function nextCronRun(pattern: string, timezone: string): Date {
  try { return cronParser.parseExpression(pattern, { tz: timezone }).next().toDate(); }
  catch { throw new Error('Invalid cron expression or timezone'); }
}

export function validateNotificationUrl(raw?: string): string | undefined {
  if (!raw) return undefined;
  const url = new URL(raw);
  const allowed = config.NOTIFICATION_ALLOWED_HOSTS.split(',').map(v => v.trim()).filter(Boolean);
  if (url.protocol !== 'https:' || !allowed.includes(url.hostname)) throw new Error('Notification host is not allowed');
  return url.toString();
}

async function removePendingOneTimeJob(id: string): Promise<void> {
  const existing = await automationQueue.getJob(`once-${id}`);
  if (!existing) return;
  if (['delayed', 'waiting'].includes(await existing.getState())) await existing.remove();
}

export async function syncAutomation(id: string): Promise<void> {
  const automation = await db.automation.findUniqueOrThrow({ where: { id } });
  if (automation.status !== 'ACTIVE') {
    await automationQueue.removeJobScheduler(id);
    await removePendingOneTimeJob(id);
    await db.automation.update({ where: { id }, data: { nextRunAt: null } });
    return;
  }
  if (automation.cron) {
    await removePendingOneTimeJob(id);
    const nextRunAt = nextCronRun(automation.cron, automation.timezone);
    await automationQueue.upsertJobScheduler(id, { pattern: automation.cron, tz: automation.timezone },
      { name: 'dispatch', data: { automationId: id }, opts: { attempts: 3, backoff: { type: 'exponential', delay: 5000 } } });
    await db.automation.update({ where: { id }, data: { nextRunAt } });
  } else if (automation.runAt) {
    await automationQueue.removeJobScheduler(id);
    if (await automationQueue.getJob(`once-${id}`)) return;
    await automationQueue.add('dispatch', { automationId: id }, { jobId: `once-${id}`, delay: Math.max(0, automation.runAt.getTime() - Date.now()), attempts: 3, backoff: { type: 'exponential', delay: 5000 } });
    await db.automation.update({ where: { id }, data: { nextRunAt: automation.runAt } });
  }
}

export async function reconcileAutomations(): Promise<void> {
  const active = await db.automation.findMany({ where: { status: 'ACTIVE' }, select: { id: true } });
  for (const automation of active) await syncAutomation(automation.id);
}

export async function dispatchAutomation(id: string, dispatchId: string): Promise<void> {
  const automation = await db.automation.findUniqueOrThrow({ where: { id } });
  if (automation.status !== 'ACTIVE') return;
  if (!automation.cron && automation.runAt && automation.runAt.getTime() > Date.now() + 1000) return;
  await enqueueExecution(automation.userId, automation.agentId, automation.prompt, automation.id, 0, `${id}:${dispatchId}`);
  await db.automation.update({ where: { id }, data: { lastRunAt: new Date(), nextRunAt: automation.cron ? nextCronRun(automation.cron, automation.timezone) : null,
    ...(!automation.cron ? { status: 'PAUSED' as const } : {}) } });
}

export async function notifyCompletion(automationId: string, executionId: string, status: string): Promise<void> {
  const automation = await db.automation.findUnique({ where: { id: automationId } });
  if (!automation?.notifyUrl) return;
  validateNotificationUrl(automation.notifyUrl);
  const response = await fetch(automation.notifyUrl, { method: 'POST', redirect: 'error', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ automationId, executionId, status }), signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error(`Notification HTTP ${response.status}`);
}
