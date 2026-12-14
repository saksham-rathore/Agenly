import { lstat, chown, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { db } from '../infra.js';
import { config } from '../config.js';
import { safeDirectory, containedPath } from '../tools/paths.js';
import { runGit } from '../projects/git.js';

export type ThreadWorkspace = { root: string; gitDir: string; commonDir: string; baseRef: string; projectId: string; threadId: string };
async function toolboxOwnership(root: string): Promise<void> {
  if (process.getuid?.() !== 0) return;
  // The toolbox runs as UID 1000; the API/worker image may run as root.
  for (const item of await readdir(root, { withFileTypes: true })) {
    const path = join(root, item.name);
    if (item.isSymbolicLink()) continue;
    if (item.isDirectory()) await toolboxOwnership(path);
    else await chown(path, 1000, 1000);
  }
  await chown(root, 1000, 1000);
}
export async function threadWorkspace(userId: string, threadId: string): Promise<ThreadWorkspace | undefined> {
  const thread = await db.thread.findFirst({ where: { id: threadId, userId } });
  if (!thread) throw new Error('Thread not found');
  if (!thread.projectId) return undefined;
  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT "id" FROM "Project" WHERE "id" = ${thread.projectId} AND "userId" = ${userId} FOR UPDATE`;
    const project = await tx.project.findFirst({ where: { id: thread.projectId!, userId } });
    if (!project || project.status !== 'READY') throw new Error('Project is not ready');
    const projectRoot = await safeDirectory(config.WORKSPACE_ROOT, [userId, 'projects', project.id], false);
    const repo = await safeDirectory(projectRoot, ['repo'], false);
    const commonDir = join(repo, '.git');
    const commonStat = await lstat(commonDir);
    if (!commonStat.isDirectory() || commonStat.isSymbolicLink()) throw new Error('Unsafe Git metadata');
    const parent = await safeDirectory(projectRoot, ['threads']);
    if (!/^[a-zA-Z0-9_-]+$/.test(threadId)) throw new Error('Invalid thread path');
    const root = join(parent, threadId), baseRef = `refs/remotes/origin/${project.defaultBranch}`;
    const exists = await lstat(root).catch(error => { if (error.code !== 'ENOENT') throw error; return null; });
    if (!exists) {
      await runGit(['worktree', 'add', '-b', `agenly/${threadId}`, '--', root, baseRef], repo, { sizeRoot: projectRoot });
      await toolboxOwnership(root);
    }
    await safeDirectory(parent, [threadId], false);
    const gitDir = await safeDirectory(commonDir, ['worktrees', threadId], false);
    const branch = await runGit([`--git-dir=${gitDir}`, `--work-tree=${root}`, 'symbolic-ref', 'HEAD'], repo);
    if (branch !== `refs/heads/agenly/${threadId}`) throw new Error('Unexpected thread worktree branch');
    return { root, gitDir, commonDir, baseRef, projectId: project.id, threadId };
  }, { timeout: (config.GITHUB_GIT_TIMEOUT_SECONDS + 10) * 1000 });
}

export async function workspaceChanges(workspace: ThreadWorkspace) {
  const prefix = [`--git-dir=${workspace.gitDir}`, `--work-tree=${workspace.root}`];
  const common = ['--no-ext-diff', '--no-textconv', '--no-renames'];
  let diff = await runGit([...prefix, 'diff', ...common, workspace.baseRef, '--'], workspace.root);
  const names = await runGit([...prefix, 'diff', ...common, '--name-only', '-z', workspace.baseRef, '--'], workspace.root);
  const untracked = await runGit([...prefix, 'ls-files', '--others', '--exclude-standard', '-z'], workspace.root);
  const newFiles = untracked.split('\0').filter(Boolean);
  for (const file of newFiles) {
    const target = await containedPath(workspace.root, file);
    const patch = await runGit([...prefix, 'diff', '--no-index', ...common, '--', process.platform === 'win32' ? 'NUL' : '/dev/null', target], workspace.root, { allowedExitCodes: [0, 1] });
    diff += `\n${patch}`;
    if (diff.length > 2_000_000) throw new Error('Git diff exceeds limit');
  }
  return { files: [...new Set([...names.split('\0'), ...newFiles].filter(Boolean))], diff, untracked: newFiles };
}
