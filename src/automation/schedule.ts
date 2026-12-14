import cronParser from 'cron-parser';
import { z } from 'zod';

export const automationFields = z.object({
  agentId: z.string().min(1), name: z.string().min(1).max(100), prompt: z.string().min(1).max(100_000),
  projectId: z.string().min(1).nullable().optional(), threadMode: z.enum(['NEW_THREAD_EACH_RUN', 'SAME_THREAD']).default('NEW_THREAD_EACH_RUN'),
  cron: z.string().min(1).max(200).nullable().optional(), runAt: z.string().datetime().nullable().optional(),
  timezone: z.string().min(1).max(100).default('UTC'), retryLimit: z.number().int().min(0).max(10).default(2),
  notifyUrl: z.string().url().nullable().optional(), status: z.enum(['ACTIVE', 'PAUSED']).default('ACTIVE'),
});
export const automationBody = automationFields.refine(v => Boolean(v.cron) !== Boolean(v.runAt), 'Set exactly one of cron or runAt');

export function validateTimezone(timezone: string) {
  try { new Intl.DateTimeFormat('en', { timeZone: timezone }).format(); }
  catch { throw new Error('Invalid timezone'); }
}
export function nextCronRun(pattern: string, timezone: string): Date {
  validateTimezone(timezone);
  try { return cronParser.parseExpression(pattern, { tz: timezone }).next().toDate(); }
  catch { throw new Error('Invalid cron expression or timezone'); }
}

function fieldDescription(value: string, label: string) {
  if (value === '*') return `every ${label}`;
  if (/^\*\/\d+$/.test(value)) return `every ${value.slice(2)} ${label}s`;
  return `${label} ${value.replace(/,/g, ', ').replace(/-/g, ' through ').replace(/\//g, ' in steps of ')}`;
}
export function previewSchedule(cron: string, timezone: string, now = new Date()) {
  validateTimezone(timezone);
  let interval;
  try { interval = cronParser.parseExpression(cron, { tz: timezone, currentDate: now }); }
  catch { throw new Error('Invalid cron expression or timezone'); }
  const nextRuns = Array.from({ length: 5 }, () => interval.next().toDate().toISOString());
  const aliases: Record<string, string> = { '@yearly': '0 0 1 1 *', '@annually': '0 0 1 1 *', '@monthly': '0 0 1 * *', '@weekly': '0 0 * * 0', '@daily': '0 0 * * *', '@midnight': '0 0 * * *', '@hourly': '0 * * * *' };
  const fields = (aliases[cron.trim()] ?? cron.trim()).split(/\s+/);
  const [minute, hour, day, month, weekday] = fields.slice(-5) as [string, string, string, string, string];
  let description: string;
  if (/^\d+$/.test(minute) && /^\d+$/.test(hour) && day === '*' && month === '*' && ['*', '1-5', '0,6'].includes(weekday)) {
    description = `${weekday === '1-5' ? 'Weekdays' : weekday === '0,6' ? 'Weekends' : 'Every day'} at ${hour.padStart(2, '0')}:${minute.padStart(2, '0')}`;
  } else if (hour === '*' && day === '*' && month === '*' && weekday === '*' && /^\*(\/\d+)?$/.test(minute)) {
    description = minute === '*' ? 'Every minute' : `Every ${minute.slice(2)} minutes`;
  } else description = [fieldDescription(minute, 'minute'), fieldDescription(hour, 'hour'), fieldDescription(day, 'day of the month'), fieldDescription(month, 'month'), fieldDescription(weekday, 'weekday (Sunday = 0)')].join('; ');
  if (fields.length === 6 && fields[0] !== '0') description += `; ${fieldDescription(fields[0]!, 'second')}`;
  return { nextRuns, description: `${description} (${timezone})` };
}
