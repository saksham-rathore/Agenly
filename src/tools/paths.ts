import { mkdir, lstat, realpath } from 'node:fs/promises';
import { resolve, sep, dirname } from 'node:path';

export function inside(root: string, path: string): boolean {
  return path === root || path.startsWith(root + sep);
}

// Check each component before creating anything; never follow a workspace junction/symlink.
export async function safeDirectory(root: string, segments: string[], create = true): Promise<string> {
  if (segments.some(part => !/^[a-zA-Z0-9_-]+$/.test(part))) throw new Error('Invalid workspace path');
  if (create) await mkdir(resolve(root), { recursive: true });
  const base = await realpath(resolve(root));
  let current = base;
  for (const part of segments) {
    current = resolve(current, part);
    let stat = await lstat(current).catch(error => {
      if (error.code !== 'ENOENT') throw error;
      return null;
    });
    if (!stat && create) {
      await mkdir(current).catch(error => { if (error.code !== 'EEXIST') throw error; });
      stat = await lstat(current);
    }
    if (!stat || stat.isSymbolicLink() || !stat.isDirectory()) throw new Error('Unsafe workspace directory');
    if (!inside(base, await realpath(current))) throw new Error('Workspace escapes configured root');
  }
  return current;
}

export async function containedPath(root: string, name: string): Promise<string> {
  const path = resolve(root, name);
  if (!inside(root, path)) throw new Error('Path escapes agent workspace');
  if (path === root) return root;
  if (!inside(root, await realpath(dirname(path)))) throw new Error('Symlink escapes agent workspace');
  try {
    if (!inside(root, await realpath(path))) throw new Error('Symlink escapes agent workspace');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  return path;
}
