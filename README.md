# Agenly backend

TypeScript API and worker for custom agents, provider model discovery, interactive executions, and scheduled automations. Interactive and scheduled runs both enter `ExecutionService.enqueue` and are processed by the same `AgentOrchestrator`.

## Architecture

```text
Fastify API (auth, agents, credentials, models, executions, SSE, automations)
  -> ExecutionService -> BullMQ execution queue -> execution worker
                                              -> AgentOrchestrator
                                                   -> context/checkpoints (PostgreSQL)
                                                   -> provider registry (HTTP adapters)
                                                   -> permissioned tools (Docker shell)
                                                   -> usage and event stream (PostgreSQL + Redis)
BullMQ repeatable scheduler -> automation dispatch worker -> ExecutionService
```

PostgreSQL is the source of truth for agents, encrypted credentials, execution checkpoints, events, usage, and automation history. Redis carries jobs and live event fanout. Workers can run independently and horizontally; each execution has a PostgreSQL lease to prevent concurrent mutation. Events persist before publication, so clients can reconnect with an event cursor. Provider calls are retried only before a response is received. Interrupted tool calls are recorded as uncertain and are not silently repeated.

## Development

1. Copy `.env.example` to `.env` and set `DATABASE_URL`, `REDIS_URL`, `ENCRYPTION_KEY`, `JWT_SECRET`, and `WORKSPACE_ROOT`.
2. Run `pnpm install`, `pnpm prisma:generate`, and `docker compose up -d`.
3. Run `pnpm prisma:migrate`, build the tool image with `docker build -t agenly-toolbox:latest -f Dockerfile.tools .`, then run `pnpm dev:api` and `pnpm dev:worker` in separate terminals.

`ENCRYPTION_KEY` is 32 bytes encoded as 64 hex characters. Docker is required for the `shell` and `git_status` tools. Tool jobs run without network access, with a read-only root filesystem and resource limits. Each execution gets a separate workspace under `WORKSPACE_ROOT/<user>/<agent>/<execution>`. Configure the workspace root on a volume accessible to all workers. Set `CUSTOM_PROVIDER_ALLOWED_HOSTS` and `NOTIFICATION_ALLOWED_HOSTS` to comma-separated HTTPS hostnames before enabling those outbound integrations. Run `pnpm prisma:deploy` before starting workers in production.

## API

All routes except `/health`, `/auth/register`, and `/auth/login` require `Authorization: Bearer <JWT>`. Create a credential before an agent. An agent has its own prompt, model, tool allowlist, limits, and workspace. POST `/executions` with `{ "agentId": "...", "input": "..." }`; GET `/executions/:id/events` streams persisted and live SSE events with `Last-Event-ID` support. POST `/executions/:id/cancel` requests cancellation. Automations use IANA time zones and a five-field cron expression or `runAt` ISO timestamp.

## Operational limits

Cost estimates require per-model input/output prices configured on the agent; provider quota and rate-limit information is returned only when exposed by the provider. Tool approval policy is deny by default through each agent's tool allowlist. The workspace path is validated on every filesystem operation. For stronger tenant isolation, deploy workers in separate containers per tenant and mount only that tenant's workspace.
