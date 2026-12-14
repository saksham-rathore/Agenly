import { randomUUID } from 'node:crypto';
import { rm, lstat } from 'node:fs/promises';
import { join } from 'node:path';
import type { Project } from '@prisma/client';
import { config } from '../config.js';
import { db, projectQueue } from '../infra.js';
import { encrypt, decrypt } from '../security.js';
import { safeDirectory } from '../tools/paths.js';
import { parseRepository, runGit } from './git.js';

export function publicProject({ githubTokenEncrypted: _token, ...project }: Project) { return project; }
export async function projectDirectory(userId: string, projectId: string, create = true) {
  return safeDirectory(config.WORKSPACE_ROOT, [userId, 'projects', projectId], create);
}
export async function getProject(userId: string, id: string) {
  const project = await db.project.findFirst({ where: { id, userId } });
  if (!project) throw new Error('Project not found');
  return project;
}
export async function queueProject(userId: string, id: string, operation: 'clone' | 'sync') {
  try { await projectQueue.add(operation, { userId, projectId: id }, { attempts: 1, removeOnComplete: 100, removeOnFail: 100 }); }
  catch {
    await db.project.updateMany({ where: { id, userId }, data: { status: 'FAILED', error: 'Project queue unavailable. Try syncing again.' } });
    throw new Error('Project queue unavailable');
  }
}
export async function createProject(userId: string, repoUrl: string, token?: string) {
  const repository = parseRepository(repoUrl);
  const id = randomUUID();
  const localPath = join(await projectDirectory(userId, id), 'repo');
  const project = await db.project.create({ data: { id, userId, ...repository, name: repository.repoName, localPath,
    githubTokenEncrypted: token ? encrypt(token) : undefined } });
  await queueProject(userId, id, 'clone');
  return publicProject(project);
}
export async function processProject(userId: string, id: string, operation: 'clone' | 'sync') {
  const project = await getProject(userId, id);
  if (project.status !== 'CLONING') return;
  try {
    parseRepository(project.repoUrl);
    const root = await projectDirectory(userId, id);
    const token = project.githubTokenEncrypted ? decrypt(project.githubTokenEncrypted) : undefined;
    if (operation === 'clone') {
      // A stalled clone can leave an incomplete directory. Its parent has been validated above.
      const repo = join(root, 'repo');
      await rm(repo, { recursive: true, force: true });
      await runGit(['clone', '--depth', '1', '--no-recurse-submodules', '--', project.repoUrl, repo], root, { token, sizeRoot: root });
    }
    const repo = await safeDirectory(root, ['repo'], false);
    if (operation === 'sync') {
      await runGit(['fetch', '--depth', '1', '--no-recurse-submodules', 'origin', '+refs/heads/*:refs/remotes/origin/*'], repo, { token, sizeRoot: root });
      await runGit(['remote', 'set-head', 'origin', '-a'], repo, { token, sizeRoot: root });
    }
    const reference = await runGit(['symbolic-ref', 'refs/remotes/origin/HEAD'], repo);
    const defaultBranch = reference.replace(/^refs\/remotes\/origin\//, '');
    if (!defaultBranch || defaultBranch === reference) throw new Error('Default branch unavailable');
    if (operation === 'sync') await runGit(['reset', '--hard', reference], repo, { sizeRoot: root });
    await db.project.updateMany({ where: { id, userId }, data: { status: 'READY', error: null, defaultBranch, localPath: repo } });
  } catch {
    await db.project.updateMany({ where: { id, userId }, data: { status: 'FAILED', error: 'Repository operation failed. Check access, repository size, and Git availability, then sync to retry.' } });
  }
}
export async function syncProject(userId: string, id: string) {
  const project = await getProject(userId, id);
  const claimed = await db.project.updateMany({ where: { id, userId, status: { not: 'CLONING' } }, data: { status: 'CLONING', error: null } });
  if (!claimed.count) throw new Error('Project operation already exists');
  const root = await projectDirectory(userId, id);
  const hasRepository = await lstat(join(root, 'repo', '.git')).then(stat => stat.isDirectory() && !stat.isSymbolicLink()).catch(() => false);
  await queueProject(userId, id, hasRepository ? 'sync' : 'clone');
  return publicProject(await getProject(userId, id));
}
export async function deleteProject(userId: string, id: string) {
  await db.$transaction(async tx => {
    await tx.$queryRaw`SELECT "id" FROM "Project" WHERE "id" = ${id} AND "userId" = ${userId} FOR UPDATE`;
    const project = await tx.project.findFirst({ where: { id, userId } });
    if (!project) throw new Error('Project not found');
    if (project.status === 'CLONING') throw new Error('Project operation already exists');
    if (await tx.execution.count({ where: { userId, thread: { projectId: id, userId }, status: { in: ['QUEUED', 'RUNNING'] } } })) throw new Error('Project has active executions');
    const root = await projectDirectory(userId, id, false);
    await rm(root, { recursive: true, force: true });
    await tx.project.deleteMany({ where: { id, userId } });
  }, { timeout: 30_000 });
}
