import { beforeEach, expect, it, vi } from 'vitest';
import { agentTemplates } from '../src/agents/templates.js';
const state = vi.hoisted(() => ({
  credential: vi.fn(), project: vi.fn(), models: vi.fn(), agent: vi.fn(), create: vi.fn(), names: vi.fn(),
}));
vi.mock('../src/infra.js', () => ({ db: { credential: { findFirst: state.credential }, project: { findFirst: state.project }, agent: { findFirst: state.agent, create: state.create, findMany: state.names } } }));
vi.mock('../src/security.js', () => ({ decrypt: () => 'key' }));
vi.mock('../src/providers/registry.js', () => ({ providerFor: () => ({ models: state.models }) }));
beforeEach(() => {
  vi.clearAllMocks(); state.credential.mockResolvedValue({ provider: 'custom', encryptedKey: 'encrypted', baseUrl: 'https://models.example' });
  state.models.mockResolvedValue(['available-model']); state.project.mockResolvedValue({ id: 'p' });
});
it('validates model membership using only the user-owned credential', async () => {
  const { validateAgentModel } = await import('../src/agents/service.js');
  await validateAgentModel('user', 'credential', 'available-model');
  expect(state.credential).toHaveBeenCalledWith({ where: { id: 'credential', userId: 'user' } });
  await expect(validateAgentModel('user', 'credential', 'other-model')).rejects.toThrow('not available');
  state.credential.mockResolvedValue(null); state.models.mockClear();
  await expect(validateAgentModel('other-user', 'credential', 'available-model')).rejects.toThrow('not found');
  expect(state.models).not.toHaveBeenCalled();
});
it('duplicates configuration without reusing the ID or timestamps', async () => {
  const { duplicateAgent } = await import('../src/agents/service.js');
  state.agent.mockResolvedValue({ id: 'old', userId: 'user', name: 'Reviewer', model: 'available-model', credentialId: 'credential', enabledTools: ['read_file'], defaultProjectId: 'p', description: 'Review code', templateKey: 'code-reviewer', createdAt: new Date(), updatedAt: new Date() });
  state.names.mockResolvedValue([{ name: 'Reviewer (copy)' }]);
  await duplicateAgent('user', 'old');
  expect(state.create).toHaveBeenCalledWith({ data: expect.objectContaining({ name: 'Reviewer (copy 2)', userId: 'user', enabledTools: ['read_file'], description: 'Review code', templateKey: 'code-reviewer' }) });
  expect(state.create.mock.calls[0]![0].data).not.toHaveProperty('id');
  expect(state.create.mock.calls[0]![0].data).not.toHaveProperty('createdAt');
  state.project.mockResolvedValue(null);
  await expect(duplicateAgent('user', 'old')).rejects.toThrow('Project not found');
});
it('provides all five templates with prompts, explicit suggested tools and limits', () => {
  expect(agentTemplates.map(t => t.name)).toEqual(['Code reviewer', 'Research scout', 'Weekly summary', 'Bug fixer', 'Docs writer']);
  for (const template of agentTemplates) {
    expect(template.systemPrompt.length).toBeGreaterThan(50);
    expect(template.suggestedTools).not.toContain('shell');
    expect(template.limits.tokenBudget).toBeGreaterThan(0);
  }
});
