import { EventEmitter } from 'node:events';
import { beforeEach, expect, it, vi } from 'vitest';
const state = vi.hoisted(() => ({ spawn: vi.fn() }));
vi.mock('node:child_process', () => ({ spawn: state.spawn }));
vi.mock('../src/config.js', () => ({ config: { GITHUB_GIT_TIMEOUT_SECONDS: 5, GITHUB_MAX_REPO_MB: 1, GITHUB_ALLOWED_HOSTS: 'github.com' } }));
beforeEach(() => {
  state.spawn.mockReset();
  state.spawn.mockImplementation(() => {
    const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter(), kill: vi.fn() });
    queueMicrotask(() => { child.stderr.emit('data', Buffer.from('private diagnostic')); child.stdout.emit('data', Buffer.from('ok')); child.emit('close', 0); });
    return child;
  });
});
it('passes Git arguments directly and keeps private tokens in temporary environment config', async () => {
  const { runGit } = await import('../src/projects/git.js');
  expect(await runGit(['clone', '--depth', '1', '--no-recurse-submodules', '--', 'https://github.com/owner/repo.git', '/repo'], '.', { token: 'private-token' })).toBe('ok');
  const [command, argv, options] = state.spawn.mock.calls[0]!;
  expect(command).toBe('git');
  expect(argv).toContain('core.hooksPath=/dev/null');
  expect(argv).toContain('--no-recurse-submodules');
  expect(argv.join(' ')).not.toContain('private-token');
  expect(options).toMatchObject({ shell: false, windowsHide: true, env: { GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'http.https://github.com/.extraheader' } });
  expect(options.env.GIT_CONFIG_VALUE_0).toBe(`Authorization: Basic ${Buffer.from('x-access-token:private-token').toString('base64')}`);
});
it('does not expose Git diagnostics on failure', async () => {
  state.spawn.mockImplementation(() => {
    const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter(), kill: vi.fn() });
    queueMicrotask(() => { child.stderr.emit('data', Buffer.from('token=secret')); child.emit('close', 128); });
    return child;
  });
  const { runGit } = await import('../src/projects/git.js');
  await expect(runGit(['fetch'], '.')).rejects.toThrow('Check repository access');
});
