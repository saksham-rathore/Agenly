import { db } from '../infra.js';
import { decrypt } from '../security.js';
import { providerFor } from '../providers/registry.js';

export async function validateAgentModel(userId: string, credentialId: string, model: string) {
  const credential = await db.credential.findFirst({ where: { id: credentialId, userId } });
  if (!credential) throw new Error('Credential not found');
  const models = await providerFor(credential.provider, decrypt(credential.encryptedKey), credential.baseUrl).models();
  if (!models.includes(model)) throw new Error('Provider model is not available for this credential');
}

export async function validateAgentProject(userId: string, projectId?: string | null) {
  if (projectId && !await db.project.findFirst({ where: { id: projectId, userId } })) throw new Error('Project not found');
}

export async function duplicateAgent(userId: string, id: string, requestedName?: string) {
  const source = await db.agent.findFirst({ where: { id, userId } });
  if (!source) throw new Error('Agent not found');
  await validateAgentModel(userId, source.credentialId, source.model);
  await validateAgentProject(userId, source.defaultProjectId);
  const base = source.name.slice(0, 80);
  let name = requestedName ?? `${base} (copy)`;
  if (!requestedName) {
    const existing = new Set((await db.agent.findMany({ where: { userId, name: { startsWith: base } }, select: { name: true } })).map(agent => agent.name));
    for (let suffix = 2; existing.has(name); suffix++) name = `${base} (copy ${suffix})`;
  }
  const { id: _id, createdAt: _created, updatedAt: _updated, ...data } = source;
  return db.agent.create({ data: { ...data, userId, name } });
}
