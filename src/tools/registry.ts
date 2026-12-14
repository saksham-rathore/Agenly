import { readFile, writeFile, readdir } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { z } from 'zod';
import type { ToolDefinition, ToolCall } from '../providers/types.js';
import { config } from '../config.js';
import { safeDirectory, containedPath } from './paths.js';
import type { ThreadWorkspace } from '../threads/workspace.js';

type ToolContext = { userId: string; agentId: string; executionId: string; signal: AbortSignal; workspace?: ThreadWorkspace };
type Tool = { definition: ToolDefinition; safeParallel: boolean; execute: (args: Record<string, unknown>, context: ToolContext) => Promise<string> };

async function workspace(context: ToolContext): Promise<string> {
  if (context.workspace) return safeDirectory(config.WORKSPACE_ROOT, [context.userId, 'projects', context.workspace.projectId, 'threads', context.workspace.threadId], false);
  return safeDirectory(config.WORKSPACE_ROOT, [context.userId, context.agentId, context.executionId]);
}

async function scopedPath(context: ToolContext, name: string): Promise<string> {
  if (context.workspace && name.split(/[\\/]/).some(part => part.toLowerCase() === '.git')) throw new Error('Git metadata access denied');
  const root = await workspace(context);
  return containedPath(root, name);
}

const pathSchema = z.object({ path: z.string().min(1) });
async function containerCommand(command: string, context: ToolContext): Promise<string> {
  const root = await workspace(context);
  const metadata = context.workspace ? ['--mount', `type=bind,src=${context.workspace.gitDir},dst=/git/worktree,readonly`, '--mount', `type=bind,src=${context.workspace.commonDir},dst=/git/common,readonly`,
    '-e', 'GIT_DIR=/git/worktree', '-e', 'GIT_COMMON_DIR=/git/common', '-e', 'GIT_WORK_TREE=/workspace', '-e', 'GIT_OPTIONAL_LOCKS=0',
    '-e', 'GIT_CONFIG_COUNT=1', '-e', 'GIT_CONFIG_KEY_0=safe.directory', '-e', 'GIT_CONFIG_VALUE_0=/workspace'] : [];
  const argv = ['run', '--rm', '--network', 'none', '--read-only', '--tmpfs', '/tmp:rw,noexec,nosuid,size=64m', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--pids-limit', '64', '--memory', '512m', '--cpus', '1',
    '--user', '1000:1000', '--mount', `type=bind,src=${root},dst=/workspace`, ...metadata, '-w', '/workspace', 'agenly-toolbox:latest', command];
  return new Promise<string>((fulfill, reject) => {
    const child = spawn('docker', argv, { windowsHide: true, signal: context.signal });
    let output = '';
    const append = (data: Buffer) => { output += data.toString(); if (output.length > 200_000) child.kill(); };
    child.stdout.on('data', append); child.stderr.on('data', append);
    child.on('error', reject);
    child.on('close', code => code === 0 ? fulfill(output) : reject(new Error(`Container exit ${code}: ${output.slice(0, 2000)}`)));
  });
}
const tools: Record<string, Tool> = {
  read_file: {
    safeParallel: true,
    definition: { name: 'read_file', description: 'Read a UTF-8 file in the agent workspace', parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] } },
    async execute(args, context) { return (await readFile(await scopedPath(context, pathSchema.parse(args).path), 'utf8')).slice(0, 200_000); },
  },
  list_files: {
    safeParallel: true,
    definition: { name: 'list_files', description: 'List files in an agent workspace directory', parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] } },
    async execute(args, context) { return JSON.stringify(await readdir(await scopedPath(context, pathSchema.parse(args).path), { withFileTypes: true }).then(items => items.map(i => ({ name: i.name, directory: i.isDirectory() })))); },
  },
  write_file: {
    safeParallel: false,
    definition: { name: 'write_file', description: 'Write a UTF-8 file in the agent workspace', parameters: { type: 'object', properties: { path: { type: 'string' }, content: { type: 'string' } }, required: ['path', 'content'] } },
    async execute(args, context) {
      const input = pathSchema.extend({ content: z.string().max(1_000_000) }).parse(args);
      await writeFile(await scopedPath(context, input.path), input.content, { flag: 'w' });
      return `Wrote ${input.content.length} characters`;
    },
  },
  shell: {
    safeParallel: false,
    definition: { name: 'shell', description: 'Run a shell command in an isolated Docker container, without network access', parameters: { type: 'object', properties: { command: { type: 'string' } }, required: ['command'] } },
    async execute(args, context) {
      const { command } = z.object({ command: z.string().min(1).max(10000) }).parse(args);
      return containerCommand(command, context);
    },
  },
  git_status: {
    safeParallel: true,
    definition: { name: 'git_status', description: 'Show Git status in the agent workspace', parameters: { type: 'object', properties: {} } },
    async execute(_args, context) { return containerCommand('git -c core.fsmonitor=false status --short', context); },
  },
  git_diff: {
    safeParallel: true,
    definition: { name: 'git_diff', description: 'Read the unified Git diff for workspace edits without running external diff drivers', parameters: { type: 'object', properties: {} } },
    async execute(_args, context) { return containerCommand('git -c core.fsmonitor=false diff --no-ext-diff --no-textconv HEAD --', context); },
  },
};

export const toolNames = Object.keys(tools);
export const toolCatalog = Object.values(tools).map(tool => ({ name: tool.definition.name, description: tool.definition.description,
  risk: tool.definition.name === 'shell' ? 'high' : tool.definition.name === 'write_file' ? 'medium' : 'low' }));
export function definitions(enabled: string[]): ToolDefinition[] { return enabled.map(name => tools[name]?.definition).filter((v): v is ToolDefinition => !!v); }
export function parallelSafe(calls: ToolCall[]): boolean { return calls.every(c => tools[c.name]?.safeParallel); }
export async function executeTool(call: ToolCall, enabled: string[], context: ToolContext): Promise<string> {
  if (!enabled.includes(call.name) || !tools[call.name]) throw new Error(`Tool denied: ${call.name}`);
  return tools[call.name]!.execute(call.arguments, context);
}
