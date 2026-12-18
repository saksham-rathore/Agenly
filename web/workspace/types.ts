export type Provider = { id: string; name: string; provider: string; baseUrl?: string };
export type Agent = { id: string; name: string; description?: string; templateKey?: string; defaultProjectId?: string; credentialId: string; model: string; systemPrompt: string; enabledTools: string[]; maxIterations: number; maxOutputTokens: number; tokenBudget: number; timeoutSeconds: number };
export type Template = { key: string; name: string; description: string; systemPrompt: string; suggestedTools: string[]; limits: Pick<Agent, 'maxIterations' | 'maxOutputTokens' | 'tokenBudget' | 'timeoutSeconds'> };
export type Tool = { name: string; description: string; risk: string };
export type Usage = { inputTokens: number; outputTokens: number; model: string; provider: string; costUsd: string | null; createdAt: string };
export type Message = { role: string; content: string; toolCallId?: string; toolCalls?: { id: string; name: string; arguments: Record<string, unknown> }[] };
export type Run = { id: string; threadId?: string; input: string; agentId: string; status: string; output?: string; error?: string; createdAt: string; startedAt?: string; finishedAt?: string; messages?: Message[]; usage?: Usage[] };
export type Project = { id: string; name: string; repoUrl: string; repoOwner: string; repoName: string; defaultBranch: string; status: string; error?: string };
export type Thread = { id: string; title: string; projectId?: string; agentId: string; automationId?: string; archivedAt?: string; updatedAt: string; executions?: Run[] };
export type Conversation = Thread & { executions: Run[]; messages: (Message & { executionId: string })[] };
export type Schedule = { id: string; name: string; prompt: string; agentId: string; projectId?: string; status: string; cron?: string; runAt?: string; timezone: string; nextRunAt?: string; lastRunAt?: string; threadMode: string; retryLimit: number; notifyUrl?: string };
export type Preview = { nextRuns: string[]; description: string };
export const active = (status: string) => ['RUNNING', 'QUEUED', 'CLONING'].includes(status);
export const date = (iso?: string) => iso ? new Date(iso).toLocaleString() : '—';
export const total = (records: Usage[]) => records.reduce((sum, u) => sum + u.inputTokens + u.outputTokens, 0).toLocaleString();
export function relative(iso: string) { const minutes = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 60000)); return minutes < 1 ? 'now' : minutes < 60 ? `${minutes}m` : minutes < 1440 ? `${Math.floor(minutes / 60)}h` : `${Math.floor(minutes / 1440)}d`; }
export const threadUrl = (thread: Thread) => thread.projectId ? `/workspace/p/${thread.projectId}/t/${thread.id}` : `/workspace?thread=${thread.id}`;
