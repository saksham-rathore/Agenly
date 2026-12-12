import { createServer } from 'node:http';
import { randomUUID, randomBytes } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

if (!['localhost', '127.0.0.1'].includes(new URL(process.env.DATABASE_URL).hostname)) {
  throw new Error('This smoke test only runs against local PostgreSQL');
}

const db = new PrismaClient();
const provider = createServer(async (request, response) => {
  if (request.url === '/api/tags') {
    response.setHeader('Content-Type', 'application/json');
    response.end(JSON.stringify({ models: [{ name: 'smoke-model' }] }));
    return;
  }
  if (request.url !== '/v1/chat/completions') { response.writeHead(404).end(); return; }
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  const body = JSON.parse(Buffer.concat(chunks).toString());
  const resultCount = body.messages.filter(message => message.role === 'tool').length;
  const delta = resultCount === 0
    ? { tool_calls: [{ index: 0, id: 'call-1', function: { name: 'write_file', arguments: '{"path":"smoke.txt","content":"hello"}' } }] }
    : resultCount === 1
      ? { tool_calls: [{ index: 0, id: 'call-2', function: { name: 'read_file', arguments: '{"path":"smoke.txt"}' } }] }
      : { content: 'Read back: hello' };
  response.writeHead(200, { 'Content-Type': 'text/event-stream' });
  response.write(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\n`);
  response.write(`data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 10, completion_tokens: 5 } })}\n\n`);
  response.end('data: [DONE]\n\n');
});

const base = 'http://localhost:3000';
const json = async (path, method, body, token) => {
  const response = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const data = await response.json();
  if (!response.ok) throw new Error(`${method} ${path}: HTTP ${response.status} ${JSON.stringify(data)}`);
  return data;
};

let userId;
try {
  await new Promise(resolve => provider.listen(11434, resolve));
  const registration = await json('/auth/register', 'POST', { email: `smoke-${randomUUID()}@example.test`, password: randomBytes(24).toString('hex') });
  userId = registration.user.id;
  const token = registration.token;
  const credential = await json('/credentials', 'POST', { name: 'smoke', provider: 'ollama', apiKey: 'local-test' }, token);
  const models = await json(`/credentials/${credential.id}/models`, 'GET', undefined, token);
  if (!models.models.includes('smoke-model')) throw new Error('Model discovery failed');
  const agent = await json('/agents', 'POST', { name: 'smoke-agent', systemPrompt: 'Use tools.', credentialId: credential.id, model: 'smoke-model', enabledTools: ['write_file', 'read_file'] }, token);
  const queued = await json('/executions', 'POST', { agentId: agent.id, input: 'Write hello, read it, and report.' }, token);
  let execution;
  for (let attempt = 0; attempt < 80; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 250));
    execution = await json(`/executions/${queued.id}`, 'GET', undefined, token);
    if (['COMPLETED', 'FAILED', 'CANCELLED'].includes(execution.status)) break;
  }
  const toolResults = execution?.messages?.filter(message => message.role === 'tool') ?? [];
  if (execution?.status !== 'COMPLETED' || execution.output !== 'Read back: hello' || toolResults.length !== 2 || execution.usage.length !== 3) {
    throw new Error(`Agent loop failed: status=${execution?.status}, tools=${toolResults.length}, usage=${execution?.usage?.length}`);
  }
  console.log(JSON.stringify({ status: execution.status, toolResults: toolResults.length, modelCalls: execution.usage.length }));
} finally {
  provider.close();
  if (userId) {
    await db.execution.deleteMany({ where: { userId } });
    await db.automation.deleteMany({ where: { userId } });
    await db.agent.deleteMany({ where: { userId } });
    await db.credential.deleteMany({ where: { userId } });
    await db.user.delete({ where: { id: userId } });
  }
  await db.$disconnect();
}
