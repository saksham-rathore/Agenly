import Fastify, { type FastifyRequest } from 'fastify';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join, extname } from 'node:path';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import { compare, hash } from 'bcryptjs';
import { z } from 'zod';
import { config } from '../config.js';
import { db, redis } from '../infra.js';
import { encrypt, decrypt, issueToken, verifyToken } from '../security.js';
import { providerFor } from '../providers/registry.js';
import { toolNames, toolCatalog } from '../tools/registry.js';
import { agentTemplates } from '../agents/templates.js';
import { validateAgentModel, validateAgentProject, duplicateAgent } from '../agents/service.js';
import { enqueueExecution, requestCancellation } from '../execution/service.js';
import { nextCronRun, syncAutomation, validateNotificationUrl, dispatchAutomation } from '../automation/service.js';
import { automationBody, automationFields, previewSchedule, validateTimezone } from '../automation/schedule.js';
import { projectRoutes } from './projects.js';
import { threadRoutes } from './threads.js';

const app = Fastify({ logger: { redact: ['req.headers.authorization', 'req.body.apiKey', 'req.body.githubToken', '*.githubToken', '*.githubTokenEncrypted', 'res.headers.authorization'] }, bodyLimit: 1_000_000 });
declare module 'fastify' { interface FastifyRequest { userId: string } }
await app.register(cors, { origin: false });
await app.register(helmet);
await app.register(rateLimit, { max: 100, timeWindow: '1 minute' });

const authBody = z.object({ email: z.string().email().max(255).transform(v => v.toLowerCase()), password: z.string().min(12).max(200) });
const credentialBody = z.object({ name: z.string().min(1).max(100), provider: z.enum(['openai', 'anthropic', 'gemini', 'openrouter', 'groq', 'deepseek', 'ollama', 'custom']),
  apiKey: z.string().min(1), baseUrl: z.string().url().optional() }).refine(v => !v.baseUrl || ['custom', 'ollama'].includes(v.provider), 'baseUrl is only supported for custom and Ollama providers');
const agentBody = z.object({ name: z.string().min(1).max(100), systemPrompt: z.string().min(1).max(100_000), credentialId: z.string(), model: z.string().min(1),
  description: z.string().max(2000).nullable().optional(), templateKey: z.string().max(100).nullable().optional(), defaultProjectId: z.string().min(1).nullable().optional(),
  enabledTools: z.array(z.string()).default([]), maxIterations: z.number().int().min(1).max(100).default(20), maxOutputTokens: z.number().int().min(1).max(32768).default(4096),
  tokenBudget: z.number().int().min(1).max(10_000_000).default(100000), timeoutSeconds: z.number().int().min(1).max(3600).default(600),
  inputPricePerMillion: z.number().nonnegative().optional(), outputPricePerMillion: z.number().nonnegative().optional() });

app.setErrorHandler((error, _request, reply) => {
  if ((error as { statusCode?: number }).statusCode === 429) return reply.code(429).send({ error: 'Too many requests' });
  if ((error as { code?: string }).code === 'P2002') return reply.code(409).send({ error: 'That name or email is already in use.' });
  if (error instanceof z.ZodError) return reply.code(400).send({ error: 'Validation failed', details: error.flatten() });
  const message = error instanceof Error ? error.message : 'Internal error';
  const code = /not found/i.test(message) ? 404 : /denied|unauthorized/i.test(message) ? 403 : /already exists/i.test(message) ? 409 : 400;
  app.log.error(error);
  return reply.code(code).send({ error: code === 400 && !/^(Provider|Notification|Custom|Unsupported)/.test(message) ? 'Request failed' : message });
});

const webRoot = join(process.cwd(), 'dist', 'web');
const pages = ['/', '/signin', '/signup', '/workspace', '/workspace/:section', '/workspace/p/:projectId', '/workspace/p/:projectId/t/:threadId'];
const types: Record<string,string> = { '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.woff2': 'font/woff2', '.woff':'font/woff', '.svg': 'image/svg+xml' };
const staticRoute = { config: { rateLimit: false as const } };
for (const path of pages) app.get(path, staticRoute, async (_, reply) =>
  reply.type('text/html').header('Cache-Control', 'no-cache').send(await readFile(join(webRoot, 'index.html'))));
app.get('/assets/:file', staticRoute, async (request, reply) => {
  const { file } = request.params as { file: string };
  const type = types[extname(file)];
  if (!type || !/^[\w.-]+$/.test(file)) return reply.code(404).send();
  const data = await readFile(join(webRoot, 'assets', file)).catch(() => null);
  if (!data) return reply.code(404).send();
  return reply.type(type).header('Cache-Control', 'public, max-age=31536000, immutable').send(data);
});
app.addHook('onRequest', async (request, reply) => {
  if ([...pages, '/assets/:file','/health','/ready','/auth/register','/auth/login'].includes(request.routeOptions.url ?? '')) return;
  const token = request.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
  if (!token) return reply.code(401).send({ error: 'Unauthorized' });
  try { request.userId = await verifyToken(token); }
  catch { return reply.code(401).send({ error: 'Unauthorized' }); }
});
const uid = (request: FastifyRequest) => request.userId;
const params = (request: { params: unknown }) => z.object({ id: z.string() }).parse(request.params).id;
projectRoutes(app);
threadRoutes(app);

app.get('/health', async () => ({ ok: true }));
app.get('/ready', async (_request, reply) => {
  try { await Promise.all([db.$queryRaw`SELECT 1`, redis.ping()]); return { ready: true }; }
  catch { return reply.code(503).send({ ready: false }); }
});
app.post('/auth/register', async (request, reply) => {
  const body = authBody.parse(request.body);
  if (await db.user.findUnique({ where: { email: body.email } })) return reply.code(409).send({ error: 'Email already exists' });
  const user = await db.user.create({ data: { email: body.email, passwordHash: await hash(body.password, 12) } });
  return reply.code(201).send({ token: await issueToken(user.id), user: { id: user.id, email: user.email } });
});
app.post('/auth/login', async (request, reply) => {
  const body = authBody.parse(request.body);
  const user = await db.user.findUnique({ where: { email: body.email } });
  if (!user || !await compare(body.password, user.passwordHash)) return reply.code(401).send({ error: 'Invalid credentials' });
  return { token: await issueToken(user.id), user: { id: user.id, email: user.email } };
});

app.get('/credentials', async request => db.credential.findMany({ where: { userId: uid(request) }, select: { id: true, name: true, provider: true, baseUrl: true, createdAt: true } }));
app.post('/credentials', async (request, reply) => {
  const body = credentialBody.parse(request.body);
  providerFor(body.provider, body.apiKey, body.baseUrl);
  const credential = await db.credential.create({ data: { userId: uid(request), name: body.name, provider: body.provider, encryptedKey: encrypt(body.apiKey), baseUrl: body.baseUrl } });
  return reply.code(201).send({ id: credential.id, name: credential.name, provider: credential.provider, baseUrl: credential.baseUrl });
});
app.delete('/credentials/:id', async (request, reply) => {
  const result = await db.credential.deleteMany({ where: { id: params(request), userId: uid(request), agents: { none: {} } } });
  if (!result.count) throw new Error('Credential not found or in use');
  return reply.code(204).send();
});
app.patch('/credentials/:id', async request => {
  const body = z.object({ apiKey: z.string().min(1) }).parse(request.body);
  const result = await db.credential.updateMany({ where: { id: params(request), userId: uid(request) }, data: { encryptedKey: encrypt(body.apiKey) } });
  if (!result.count) throw new Error('Credential not found');
  return { updated: true };
});
app.get('/credentials/:id/models', async request => {
  const credential = await db.credential.findFirst({ where: { id: params(request), userId: uid(request) } });
  if (!credential) throw new Error('Credential not found');
  return { models: await providerFor(credential.provider, decrypt(credential.encryptedKey), credential.baseUrl).models() };
});

app.get('/tools', async request => {
  const query = z.object({ format: z.enum(['names', 'details']).default('names') }).parse(request.query);
  return { tools: query.format === 'details' ? toolCatalog : toolNames, definitions: toolCatalog };
});
app.get('/agent-templates', async request => { z.object({}).parse(request.query); return { templates: agentTemplates }; });
app.post('/agents/:id/duplicate', async (request, reply) => {
  const body = z.object({ name: z.string().min(1).max(100).optional() }).parse(request.body ?? {});
  return reply.code(201).send(await duplicateAgent(uid(request), params(request), body.name));
});
app.get('/agents', async request => db.agent.findMany({ where: { userId: uid(request) }, include: { credential: { select: { name: true, provider: true } } }, orderBy: { updatedAt: 'desc' } }));
app.post('/agents', async (request, reply) => {
  const body = agentBody.parse(request.body);
  if (body.enabledTools.some(t => !toolNames.includes(t))) throw new Error('Unknown tool');
  await validateAgentModel(uid(request), body.credentialId, body.model);
  await validateAgentProject(uid(request), body.defaultProjectId);
  const agent = await db.agent.create({ data: { ...body, userId: uid(request) } });
  return reply.code(201).send(agent);
});
app.patch('/agents/:id', async request => {
  const body = agentBody.partial().parse(request.body);
  if (body.enabledTools?.some(t => !toolNames.includes(t))) throw new Error('Unknown tool');
  const previous = await db.agent.findFirst({ where: { id: params(request), userId: uid(request) } });
  if (!previous) throw new Error('Agent not found');
  if (body.credentialId || body.model) await validateAgentModel(uid(request), body.credentialId ?? previous.credentialId, body.model ?? previous.model);
  await validateAgentProject(uid(request), body.defaultProjectId);
  const result = await db.agent.updateMany({ where: { id: params(request), userId: uid(request) }, data: body });
  if (!result.count) throw new Error('Agent not found');
  return db.agent.findFirstOrThrow({ where: { id: params(request), userId: uid(request) } });
});
app.delete('/agents/:id', async (request, reply) => {
  const result = await db.agent.deleteMany({ where: { id: params(request), userId: uid(request), executions: { none: {} }, automations: { none: {} }, threads: { none: {} } } });
  if (!result.count) throw new Error('Agent not found or in use');
  return reply.code(204).send();
});

app.post('/executions', async (request, reply) => {
  const body = z.object({ agentId: z.string(), input: z.string().min(1).max(100_000) }).parse(request.body);
  const execution = await enqueueExecution(uid(request), body.agentId, body.input);
  return reply.code(202).send({ id: execution.id, status: execution.status });
});
app.get('/executions', async request => db.execution.findMany({ where: { userId: uid(request) }, select: { id: true, agentId: true, automationId: true, status: true, input: true, output: true, error: true, createdAt: true, finishedAt: true }, orderBy: { createdAt: 'desc' }, take: 100 }));
app.get('/executions/:id', async request => {
  const execution = await db.execution.findFirst({ where: { id: params(request), userId: uid(request) }, include: { usage: true } });
  if (!execution) throw new Error('Execution not found');
  return execution;
});
app.post('/executions/:id/cancel', async request => requestCancellation(uid(request), params(request)));
app.get('/usage', async request => {
  const records = await db.usageRecord.findMany({ where: { execution: { userId: uid(request) } }, select: { provider: true, model: true, inputTokens: true, outputTokens: true, costUsd: true, createdAt: true }, orderBy: { createdAt: 'desc' }, take: 1000 });
  return { records };
});
app.get('/executions/:id/events', async (request, reply) => {
  const id = params(request);
  if (!await db.execution.findFirst({ where: { id, userId: uid(request) }, select: { id: true } })) throw new Error('Execution not found');
  const lastEventId = (request.headers['last-event-id'] as string | undefined) ?? '0';
  if (!/^\d+$/.test(lastEventId)) throw new Error('Invalid Last-Event-ID');
  const subscriber = redis.duplicate();
  await subscriber.subscribe(`execution:${id}`);
  reply.hijack();
  reply.raw.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive' });
  let cursor = BigInt(lastEventId);
  const send = (event: { id: string; type: string; payload: unknown }) => {
    if (BigInt(event.id) <= cursor) return;
    cursor = BigInt(event.id);
    reply.raw.write(`id: ${event.id}\nevent: ${event.type}\ndata: ${JSON.stringify(event.payload)}\n\n`);
  };
  const pending: { id: string; type: string; payload: unknown }[] = [];
  let replaying = true;
  subscriber.on('message', (_channel: string, data: string) => { const event = JSON.parse(data); if (replaying) pending.push(event); else send(event); });
  while (true) {
    const history = await db.executionEvent.findMany({ where: { executionId: id, id: { gt: cursor } }, orderBy: { id: 'asc' }, take: 1000 });
    for (const event of history) send({ id: event.id.toString(), type: event.type, payload: event.payload });
    if (history.length < 1000) break;
  }
  replaying = false; for (const event of pending) send(event);
  const keepAlive = setInterval(() => reply.raw.write(': heartbeat\n\n'), 15000);
  request.raw.on('close', () => { clearInterval(keepAlive); void subscriber.quit(); });
});

app.get('/automations', async request => db.automation.findMany({ where: { userId: uid(request) }, orderBy: { createdAt: 'desc' } }));
app.get('/automations/preview', async request => {
  const query = z.object({ cron: z.string().min(1).max(200), timezone: z.string().min(1).max(100).default('UTC') }).parse(request.query);
  return previewSchedule(query.cron, query.timezone);
});
app.post('/automations', async (request, reply) => {
  const body = automationBody.parse(request.body);
  if (!await db.agent.findFirst({ where: { id: body.agentId, userId: uid(request) } })) throw new Error('Agent not found');
  if (body.projectId && !await db.project.findFirst({ where: { id: body.projectId, userId: uid(request) } })) throw new Error('Project not found');
  validateTimezone(body.timezone);
  validateNotificationUrl(body.notifyUrl);
  if (body.cron) nextCronRun(body.cron, body.timezone);
  if (body.runAt && new Date(body.runAt).getTime() <= Date.now()) throw new Error('runAt must be in the future');
  const automation = await db.automation.create({ data: { ...body, userId: uid(request), runAt: body.runAt ? new Date(body.runAt) : undefined } });
  await syncAutomation(automation.id, uid(request));
  return reply.code(201).send(automation);
});
app.patch('/automations/:id', async request => {
  const patch = automationFields.partial().parse(request.body);
  const previous = await db.automation.findFirst({ where: { id: params(request), userId: uid(request) } });
  if (!previous) throw new Error('Automation not found');
  const body = automationBody.parse({ ...previous, runAt: previous.runAt?.toISOString() ?? null, ...patch,
    ...(patch.cron && patch.runAt === undefined ? { runAt: null } : {}), ...(patch.runAt && patch.cron === undefined ? { cron: null } : {}) });
  if (!await db.agent.findFirst({ where: { id: body.agentId, userId: uid(request) } })) throw new Error('Agent not found');
  if (body.projectId && !await db.project.findFirst({ where: { id: body.projectId, userId: uid(request) } })) throw new Error('Project not found');
  validateTimezone(body.timezone);
  validateNotificationUrl(body.notifyUrl);
  if (body.cron) nextCronRun(body.cron, body.timezone);
  if (patch.runAt && new Date(patch.runAt).getTime() <= Date.now()) throw new Error('runAt must be in the future');
  await db.automation.updateMany({ where: { id: previous.id, userId: uid(request) }, data: { ...body, runAt: body.runAt ? new Date(body.runAt) : null } });
  await syncAutomation(previous.id, uid(request), previous);
  return db.automation.findFirstOrThrow({ where: { id: previous.id, userId: uid(request) } });
});
app.post('/automations/:id/run', async (request, reply) => {
  z.object({}).parse(request.body ?? {});
  if (!await db.automation.findFirst({ where: { id: params(request), userId: uid(request) } })) throw new Error('Automation not found');
  const execution = await dispatchAutomation(params(request), `manual-${randomUUID()}`, { userId: uid(request), manual: true });
  return reply.code(202).send({ id: execution!.id, threadId: execution!.threadId, status: execution!.status });
});
app.get('/automations/:id/history', async request => {
  if (!await db.automation.findFirst({ where: { id: params(request), userId: uid(request) } })) throw new Error('Automation not found');
  return db.execution.findMany({ where: { automationId: params(request), userId: uid(request) }, orderBy: { createdAt: 'desc' }, take: 100 });
});
app.delete('/automations/:id', async (request, reply) => {
  const updated = await db.automation.updateMany({ where: { id: params(request), userId: uid(request) }, data: { status: 'PAUSED' } });
  if (!updated.count) throw new Error('Automation not found');
  await syncAutomation(params(request), uid(request));
  return reply.code(204).send();
});

await app.listen({ port: config.PORT, host: '0.0.0.0' });
