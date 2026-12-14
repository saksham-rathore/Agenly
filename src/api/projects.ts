import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db } from '../infra.js';
import { createProject, deleteProject, getProject, publicProject, syncProject } from '../projects/service.js';

const idParams = z.object({ id: z.string().min(1) });
export function projectRoutes(app: FastifyInstance) {
  app.post('/projects', async (request, reply) => {
    const body = z.object({ repoUrl: z.string().max(250), githubToken: z.string().min(1).max(4096).regex(/^[^\r\n]+$/).optional() }).parse(request.body);
    return reply.code(202).send(await createProject(request.userId, body.repoUrl, body.githubToken));
  });
  app.get('/projects', async request => {
    z.object({}).parse(request.query);
    return (await db.project.findMany({ where: { userId: request.userId }, orderBy: { createdAt: 'desc' } })).map(publicProject);
  });
  app.get('/projects/:id', async request => publicProject(await getProject(request.userId, idParams.parse(request.params).id)));
  app.post('/projects/:id/sync', async (request, reply) => reply.code(202).send(await syncProject(request.userId, idParams.parse(request.params).id)));
  app.delete('/projects/:id', async (request, reply) => {
    await deleteProject(request.userId, idParams.parse(request.params).id);
    return reply.code(204).send();
  });
}
