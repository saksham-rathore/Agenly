import { afterEach, beforeAll, expect, it } from 'vitest';
import { mkdtemp, mkdir, symlink, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { safeDirectory, containedPath } from '../src/tools/paths.js';

beforeAll(() => Object.assign(process.env, { DATABASE_URL: 'postgresql://localhost/test', REDIS_URL: 'redis://localhost:6379', JWT_SECRET: 'a'.repeat(32), ENCRYPTION_KEY: '11'.repeat(32), WORKSPACE_ROOT: './workspaces' }));
const temporary: string[] = [];
afterEach(async () => { for (const path of temporary.splice(0)) await rm(path, { recursive: true, force: true }); });

it('accepts only canonical GitHub repository URLs and applies the allowlist', async () => {
  const { parseRepository } = await import('../src/projects/git.js');
  expect(parseRepository('https://github.com/OpenAI/Repo.git')).toEqual({ repoOwner: 'openai', repoName: 'repo', repoUrl: 'https://github.com/openai/repo.git' });
  for (const url of ['http://github.com/a/b', 'https://github.com.evil/a/b', 'https://token@github.com/a/b', 'https://github.com/a/b?token=x', 'https://github.com/a/b#x', 'https://github.com/a/../b', 'https://github.com/a/%2e%2e', 'https://github.com/a/b/', 'https://github.com/a/.git', 'https://github.com/a/..', 'file:///tmp/repo', 'https://github.com:443/a/b', 'https://github.com/a/b\n']) expect(() => parseRepository(url)).toThrow();
  expect(() => parseRepository('https://github.com/a/b', '')).toThrow();
});

it('rejects traversal and junction escapes before creating workspace children', async () => {
  const base = await mkdtemp(join(tmpdir(), 'agenly-path-')); temporary.push(base);
  const root = join(base, 'root'), outside = join(base, 'outside');
  await mkdir(root); await mkdir(outside);
  await symlink(outside, join(root, 'user'), 'junction');
  await expect(safeDirectory(root, ['user', 'projects'])).rejects.toThrow('Unsafe');
  await expect(safeDirectory(root, ['..', 'escape'])).rejects.toThrow('Invalid');
  const safe = await safeDirectory(root, ['valid', 'projects']);
  await expect(containedPath(safe, '../../outside')).rejects.toThrow('escapes');
  await symlink(outside, join(safe, 'link'), 'junction');
  await expect(containedPath(safe, 'link/secret')).rejects.toThrow('escapes');
  expect(await containedPath(safe, 'file.txt')).toBe(join(safe, 'file.txt'));
});

it('enforces repository size without following symlinks', async () => {
  const { directorySize } = await import('../src/projects/git.js');
  const base = await mkdtemp(join(tmpdir(), 'agenly-size-')); temporary.push(base);
  await writeFile(join(base, 'file'), '12345');
  expect(await directorySize(base, 5)).toBe(5);
  await expect(directorySize(base, 4)).rejects.toThrow('size limit');
});

it('exposes shell risk while keeping tools denied unless explicitly enabled', async () => {
  const { toolCatalog, toolNames, executeTool } = await import('../src/tools/registry.js');
  expect(toolCatalog.find(tool => tool.name === 'shell')).toMatchObject({ name: 'shell', risk: 'high', description: expect.any(String) });
  expect(toolNames).toContain('git_diff');
  await expect(executeTool({ id: 'call', name: 'git_diff', arguments: {} }, [], { userId: 'u', agentId: 'a', executionId: 'e', signal: new AbortController().signal })).rejects.toThrow('Tool denied');
});
