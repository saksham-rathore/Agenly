import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db } from '../infra.js';
import { enqueueExecution } from '../execution/service.js';
import { executionMessages } from '../threads/context.js';
import { threadWorkspace, workspaceChanges } from '../threads/workspace.js';

const idParams = z.object({ id: z.string().min(1) });
export function threadRoutes(app: FastifyInstance) {
  app.post('/threads', async (request, reply) => {
    const body = z.object({ agentId: z.string().min(1), projectId: z.string().min(1).nullable().optional(), title: z.string().trim().min(1).max(200).optional() }).parse(request.body);
    const agent = await db.agent.findFirst({ where: { id: body.agentId, userId: request.userId } });
    if (!agent) throw new Error('Agent not found');
    const projectId = body.projectId === undefined ? agent.defaultProjectId : body.projectId;
    if (projectId && !await db.project.findFirst({ where: { id: projectId, userId: request.userId, status: 'READY' } })) throw new Error('Ready project not found');
    return reply.code(201).send(await db.thread.create({ data: { userId: request.userId, agentId: agent.id, projectId, title: body.title ?? 'New thread' } }));
  });
  app.get('/threads', async request => {
    const query = z.object({ projectId: z.string().min(1).optional(), archived: z.enum(['true', 'false']).optional() }).parse(request.query);
    return db.thread.findMany({ where: { userId: request.userId, projectId: query.projectId, ...(query.archived === 'true' ? { archivedAt: { not: null } } : { archivedAt: null }) }, include: { executions: { where: { userId: request.userId }, orderBy: { createdAt: 'desc' }, take: 1, select: { id: true, status: true } } }, orderBy: { updatedAt: 'desc' }, take: 100 });
  });
  app.get('/threads/:id', async request => {
    const thread = await db.thread.findFirst({ where: { id: idParams.parse(request.params).id, userId: request.userId } });
    if (!thread) throw new Error('Thread not found');
    const executions = await db.execution.findMany({ where: { threadId: thread.id, userId: request.userId }, include: { usage: true }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    return { ...thread, executions, messages: executions.flatMap(execution => executionMessages(execution).map(message => ({ ...message, executionId: execution.id }))) };
  });
  app.patch('/threads/:id', async request => {
    const id = idParams.parse(request.params).id;
    const body = z.object({ title: z.string().trim().min(1).max(200).optional(), archive: z.boolean().optional() }).parse(request.body);
    const updated = await db.thread.updateMany({ where: { id, userId: request.userId }, data: { title: body.title, ...(body.archive === undefined ? {} : { archivedAt: body.archive ? new Date() : null }) } });
    if (!updated.count) throw new Error('Thread not found');
    return db.thread.findFirstOrThrow({ where: { id, userId: request.userId } });
  });
  app.post('/threads/:id/messages', async (request, reply) => {
    const body = z.object({ input: z.string().min(1).max(100_000), agentId: z.string().min(1).optional() }).parse(request.body);
    const thread = await db.thread.findFirst({ where: { id: idParams.parse(request.params).id, userId: request.userId } });
    if (!thread) throw new Error('Thread not found');
    const execution = await enqueueExecution(request.userId, body.agentId ?? thread.agentId, body.input, undefined, 0, undefined, thread.id);
    return reply.code(202).send({ id: execution.id, threadId: thread.id, status: execution.status });
  });
  app.get('/threads/:id/changes', async request => {
    const workspace = await threadWorkspace(request.userId, idParams.parse(request.params).id);
    return workspace ? workspaceChanges(workspace) : { files: [], diff: '', untracked: [] };
  });
}
