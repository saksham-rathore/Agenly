import { spawn } from 'node:child_process';
import { readdir, lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { config } from '../config.js';

export function parseRepository(raw: string, allowedHosts = config.GITHUB_ALLOWED_HOSTS) {
  const match = /^https:\/\/(github\.com)\/([A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?)\/([A-Za-z0-9_.-]{1,100})$/.exec(raw);
  if (!match || match[0] !== raw || !allowedHosts.split(',').map(h => h.trim().toLowerCase()).includes(match[1]!)) throw new Error('GitHub repository URL is not allowed');
  const repoOwner = match[2]!.toLowerCase();
  const repoName = match[3]!.replace(/\.git$/, '').toLowerCase();
  if (!repoName || repoName === '.' || repoName === '..' || repoOwner.includes('--')) throw new Error('Invalid GitHub repository URL');
  return { repoOwner, repoName, repoUrl: `https://github.com/${repoOwner}/${repoName}.git` };
}

export async function directorySize(path: string, limit: number): Promise<number> {
  let total = 0;
  async function visit(dir: string): Promise<void> {
    const entries = await readdir(dir, { withFileTypes: true }).catch(error => { if (error.code !== 'ENOENT') throw error; return []; });
    for (const entry of entries) {
      const child = join(dir, entry.name);
      const stat = await lstat(child).catch(error => { if (error.code !== 'ENOENT') throw error; return null; });
      if (!stat) continue; // Git renames temporary packs while the size monitor scans.
      if (stat.isSymbolicLink()) continue;
      if (stat.isDirectory()) await visit(child);
      else total += stat.size;
      if (total > limit) throw new Error('Repository exceeds configured size limit');
    }
  }
  await visit(path);
  return total;
}

export async function runGit(args: string[], cwd: string, options: { token?: string; sizeRoot?: string; signal?: AbortSignal; allowedExitCodes?: number[] } = {}): Promise<string> {
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null', GIT_LFS_SKIP_SMUDGE: '1', GIT_OPTIONAL_LOCKS: '0' };
  // Environment config is temporary, never written into .git/config or passed in argv.
  for (const key of Object.keys(env)) if (/^GIT_(CONFIG_(COUNT|KEY_|VALUE_)|DIR$|WORK_TREE$|INDEX_FILE$|OBJECT_DIRECTORY$|ALTERNATE_OBJECT_DIRECTORIES$)/.test(key)) delete (env as Record<string, string | undefined>)[key];
  const gitEnv: NodeJS.ProcessEnv = { ...env, GIT_CONFIG_COUNT: options.token ? '1' : '0' };
  if (options.token) {
    gitEnv.GIT_CONFIG_KEY_0 = 'http.https://github.com/.extraheader';
    gitEnv.GIT_CONFIG_VALUE_0 = `Authorization: Basic ${Buffer.from(`x-access-token:${options.token}`).toString('base64')}`;
  }
  const limit = config.GITHUB_MAX_REPO_MB * 1024 * 1024;
  if (options.sizeRoot) await directorySize(options.sizeRoot, limit);
  return new Promise((fulfill, reject) => {
    const child = spawn('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false', '-c', 'credential.helper=', '-c', 'protocol.file.allow=never', '-c', 'protocol.ext.allow=never', '-c', 'http.followRedirects=false', ...args],
      { cwd, env: gitEnv, shell: false, windowsHide: true, signal: options.signal });
    let output = '', failure: Error | undefined, checking = false;
    const stop = (message: string) => { failure ??= new Error(message); child.kill('SIGKILL'); };
    const timeout = setTimeout(() => stop('Git operation timed out'), config.GITHUB_GIT_TIMEOUT_SECONDS * 1000);
    const sizeTimer = options.sizeRoot ? setInterval(() => {
      if (checking) return;
      checking = true;
      void directorySize(options.sizeRoot!, limit).catch(() => stop('Repository exceeds configured size limit')).finally(() => { checking = false; });
    }, 250) : undefined;
    child.stdout.on('data', (chunk: Buffer) => { output += chunk.toString(); if (output.length > 2_000_000) stop('Git output exceeds limit'); });
    child.stderr.on('data', () => {}); // Git diagnostics can contain authentication data; never expose them.
    const cleanup = () => { clearTimeout(timeout); if (sizeTimer) clearInterval(sizeTimer); };
    child.on('error', () => { cleanup(); reject(new Error('Git operation could not start')); });
    child.on('close', async code => {
      cleanup();
      if (failure || code === null || !(options.allowedExitCodes ?? [0]).includes(code)) return reject(failure ?? new Error('Git operation failed. Check repository access and try again.'));
      try { if (options.sizeRoot) await directorySize(options.sizeRoot, limit); fulfill(output.trimEnd()); }
      catch { reject(new Error('Repository exceeds configured size limit')); }
    });
  });
}
