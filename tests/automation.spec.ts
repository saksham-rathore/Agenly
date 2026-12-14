import { beforeEach, expect, it, vi } from 'vitest';
import { previewSchedule, automationBody, automationFields } from '../src/automation/schedule.js';

const state = vi.hoisted(() => ({
  execution: { id: 'run', userId: 'user', agentId: 'agent', input: 'prompt', threadId: 'thread', status: 'FAILED', retryAttempt: 0, automation: { id: 'auto', retryLimit: 2 } },
  automation: { id: 'auto', userId: 'user', agentId: 'agent', name: 'Task', prompt: 'Review changes', projectId: 'project', threadMode: 'SAME_THREAD', status: 'ACTIVE', cron: '0 9 * * *', timezone: 'UTC', runAt: null as Date | null },
  enqueue: vi.fn(), add: vi.fn(), upsert: vi.fn(), update: vi.fn(), getJob: vi.fn(), remove: vi.fn(),
}));
vi.mock('../src/config.js', () => ({ config: { NOTIFICATION_ALLOWED_HOSTS: '' } }));
vi.mock('../src/infra.js', () => ({
  db: { execution: { findUniqueOrThrow: vi.fn(async () => state.execution) }, automation: { findFirstOrThrow: vi.fn(async () => state.automation), update: state.update },
    agent: { findFirstOrThrow: vi.fn(async () => ({ id: 'agent', defaultProjectId: null })) }, thread: { upsert: state.upsert } },
  automationQueue: { add: state.add, getJob: state.getJob, removeJobScheduler: vi.fn(), upsertJobScheduler: vi.fn() },
}));
vi.mock('../src/execution/service.js', () => ({ enqueueExecution: state.enqueue }));
beforeEach(() => {
  vi.clearAllMocks(); state.getJob.mockResolvedValue(null); state.enqueue.mockResolvedValue({ id: 'run' });
  Object.assign(state.execution, { status: 'FAILED', retryAttempt: 0 }); state.execution.automation.retryLimit = 2;
  Object.assign(state.automation, { status: 'ACTIVE', threadMode: 'SAME_THREAD', cron: '0 9 * * *', runAt: null });
});

it('previews five cron runs across daylight saving changes', () => {
  const result = previewSchedule('0 9 * * *', 'America/New_York', new Date('2026-03-07T15:00:00Z'));
  expect(result.nextRuns).toHaveLength(5);
  expect(result.nextRuns[0]).toBe('2026-03-08T13:00:00.000Z');
  expect(result.description).toBe('Every day at 09:00 (America/New_York)');
  expect(previewSchedule('*/15 * * * *', 'UTC').description).toBe('Every 15 minutes (UTC)');
  expect(() => previewSchedule('61 * * * *', 'UTC')).toThrow();
  expect(() => previewSchedule('* * * * *', 'invalid-zone')).toThrow('timezone');
});
it('validates mutually exclusive schedules and does not reset defaults on partial edits', () => {
  expect(automationFields.partial().parse({ name: 'New title' })).toEqual({ name: 'New title' });
  expect(() => automationBody.parse({ agentId: 'a', name: 'n', prompt: 'p', cron: '* * * * *', runAt: '2027-01-01T00:00:00Z' })).toThrow();
});
it('retries failures only up to retryLimit and preserves their thread', async () => {
  const { completeScheduledExecution } = await import('../src/automation/completion.js');
  state.execution.automation.retryLimit = 0;
  await completeScheduledExecution('run');
  expect(state.enqueue).not.toHaveBeenCalled(); expect(state.add).toHaveBeenCalledOnce();
  state.execution.automation.retryLimit = 2; state.execution.retryAttempt = 1;
  await completeScheduledExecution('run');
  expect(state.enqueue).toHaveBeenCalledWith('user', 'agent', 'prompt', 'auto', 2, 'retry:run', 'thread');
  state.enqueue.mockClear(); state.execution.retryAttempt = 2;
  await completeScheduledExecution('run'); expect(state.enqueue).not.toHaveBeenCalled();
  state.execution.retryAttempt = 0; state.execution.status = 'CANCELLED';
  await completeScheduledExecution('run'); expect(state.enqueue).not.toHaveBeenCalled();
});
it('uses the same thread for SAME_THREAD, distinct threads for each run, and idempotent dispatch keys', async () => {
  const { dispatchAutomation } = await import('../src/automation/service.js');
  await dispatchAutomation('auto', 'tick1', { userId: 'user' });
  const first = state.enqueue.mock.calls[0]![6];
  await dispatchAutomation('auto', 'tick2', { userId: 'user' });
  expect(state.enqueue.mock.calls[1]![6]).toBe(first);
  state.automation.threadMode = 'NEW_THREAD_EACH_RUN';
  await dispatchAutomation('auto', 'tick3', { userId: 'user' });
  const next = state.enqueue.mock.calls[2]![6];
  expect(next).not.toBe(first);
  await dispatchAutomation('auto', 'tick3', { userId: 'user' });
  expect(state.enqueue.mock.calls[3]![6]).toBe(next);
  expect(state.enqueue.mock.calls[3]![5]).toBe('auto:tick3');
});
it('runs paused automations manually without rescheduling and ignores stale one-time jobs', async () => {
  const { dispatchAutomation } = await import('../src/automation/service.js');
  state.automation.status = 'PAUSED';
  await dispatchAutomation('auto', 'scheduled'); expect(state.enqueue).not.toHaveBeenCalled();
  await dispatchAutomation('auto', 'manual', { manual: true, userId: 'user' });
  expect(state.update.mock.calls[0]![0].data).toEqual({ lastRunAt: expect.any(Date) });
  state.enqueue.mockClear(); state.automation.status = 'ACTIVE';
  await dispatchAutomation('auto', 'old', { scheduleRunAt: '2020-01-01T00:00:00.000Z' });
  expect(state.enqueue).not.toHaveBeenCalled();
});
it('removes the old one-time job when a schedule is edited', async () => {
  const { syncAutomation } = await import('../src/automation/service.js');
  const oldDate = new Date('2027-01-01T00:00:00Z');
  state.getJob.mockImplementation(async (id: string) => id === `once-auto-${oldDate.getTime()}` ? { getState: async () => 'delayed', remove: state.remove } : null);
  await syncAutomation('auto', 'user', { ...state.automation, runAt: oldDate } as never);
  expect(state.remove).toHaveBeenCalledOnce();
});
