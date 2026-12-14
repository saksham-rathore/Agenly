# Agenly

The React web app and REST API share one Fastify server. Open `http://localhost:3000/` after startup. The landing page uses sample data. Sign up at `/signup` or sign in at `/signin` to use your own providers, agents, schedules and run history at `/workspace`. The browser keeps the login token in session storage for the current tab.

The web app bundles IBM Plex Sans and the supplied Lastik Regular webfont. Theme controls are centralized in the `:root` block of `web/style.css`: `--bg`, `--text`, `--muted`, `--line`, `--font-ui`, `--font-editorial`, `--gutter`, `--section-space`, `--content-width`, `--hero-size`, and `--motion`. The landing page includes interactive workflow and sample execution views. Motion respects reduced-motion preferences; the night canvas pauses when offscreen or in a hidden tab.

The orbital hero in `web/assets/orbit-hero.png` was created with the built-in imagegen tool. Prompt: “Photoreal cinematic orbital website background; near-black space, a sharply detailed Earth curve entering from the lower right, a small distant satellite, silver-white atmospheric rim, empty left 60 percent for a headline; no text, logos, UI, colorful glow, or nebula.” The monochrome night canvas is adapted from the supplied Pixel Night references.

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

For hosted PostgreSQL and Redis when Windows DNS cannot resolve Neon, use `docker compose -f compose.cloud.yaml up -d --build` after deploying migrations. This serves the UI and API at `http://localhost:3000` and runs the worker with the hosted services from `.env`. Both containers use Google Public DNS. Stop them with `docker compose -f compose.cloud.yaml stop` before switching to native processes. The container worker supports filesystem tools, but has no Docker daemon for shell or Git tools. For those tools use the native worker with the toolbox image. A local Ollama server must be reachable from the worker.

1. Copy `.env.example` to `.env` and set `DATABASE_URL`, `DIRECT_URL`, `REDIS_URL`, `ENCRYPTION_KEY`, and `JWT_SECRET`.
2. Run `pnpm install` and `pnpm prisma:generate`. For local databases, start them with `docker compose up -d`; skip this command when using hosted PostgreSQL and Redis.
3. Run `pnpm prisma:deploy` and `pnpm build`, then start `pnpm dev:api` and `pnpm dev:worker` in separate terminals. For UI development run `pnpm dev:web` in a third terminal and refresh the browser after changes. Build the tool image with `docker build -t agenly-toolbox:latest -f Dockerfile.tools .` if an agent uses `shell` or `git_status`.

On Windows, run `./scripts/start-local.ps1` to start the local PostgreSQL and Redis containers and launch the API and worker with local connection overrides. This keeps `.env` available for hosted services. The API listens at `http://localhost:3000`; `GET /ready` checks both dependencies.

`ENCRYPTION_KEY` is 32 bytes encoded as 64 hex characters. For Neon, use the pooled URL as `DATABASE_URL` and copy the separate direct URL from Neon Connect into `DIRECT_URL` for migrations. For Redis Cloud, copy the connection URL from its connection wizard; use `rediss://` when that database requires TLS. Docker is required only for the `shell` and `git_status` tools. Tool jobs run without network access, with a read-only root filesystem and resource limits. Each execution gets a separate workspace under `WORKSPACE_ROOT/<user>/<agent>/<execution>`. Configure the workspace root on a volume accessible to all workers. Set `CUSTOM_PROVIDER_ALLOWED_HOSTS` and `NOTIFICATION_ALLOWED_HOSTS` to comma-separated HTTPS hostnames before enabling those outbound integrations.

## API

### GitHub projects

`POST /projects` accepts `{ "repoUrl": "https://github.com/owner/repo", "githubToken": "optional private-repository token" }` and returns a `CLONING` project. The worker clones it in the background; poll `GET /projects/:id` for `READY` or `FAILED`. `GET /projects` lists your projects, `POST /projects/:id/sync` fetches and resets the project checkout, and `DELETE /projects/:id` removes its files and row (busy projects must finish first). Tokens are encrypted and excluded from responses and logs.

Set `GITHUB_ALLOWED_HOSTS=github.com`, `GITHUB_GIT_TIMEOUT_SECONDS=120`, and `GITHUB_MAX_REPO_MB=512`. Only strict GitHub HTTPS URLs are accepted. Clones disable hooks, submodules, credential prompts, and redirects. Repository size is monitored during Git operations and checked again at completion; the polling cap can temporarily overshoot between checks. Use a filesystem quota for a hard storage ceiling. Install Git for native processes; `Dockerfile.app` includes it. The API and worker must share `WORKSPACE_ROOT` at the same absolute path. Project checkouts live under `<userId>/projects/<projectId>/repo`.

### Threads

Open Projects or Threads in the workspace. Project pages use `/workspace/p/:projectId` and `/workspace/p/:projectId/t/:threadId`. `POST /threads` takes `agentId`, optional `projectId`, and optional `title`. `GET /threads?projectId=...` lists active threads (`archived=true` lists archived ones); `GET /threads/:id` returns messages and executions. `PATCH /threads/:id` accepts `title` and `archive`. `POST /threads/:id/messages` accepts `input` and an optional agent override and returns the new execution ID. SSE remains at `/executions/:id/events` with the existing events and `Last-Event-ID` replay.

The first message titles an unnamed thread. Earlier turns seed the model context, with the existing token-budget trimming; queued messages in one thread execute in order. Project threads use branches `agenly/<threadId>` and persistent worktrees under `<userId>/projects/<projectId>/threads/<threadId>`. `GET /threads/:id/changes` returns changed files, untracked files, and a unified diff against the project's current default branch. `git_diff` is opt-in, like every tool. Toolbox worktrees mount Git metadata read-only, allowing status/diff and file edits but preventing changes to shared repository metadata. Ensure the toolbox's UID 1000 can write workspace files. The Changes API uses host Git and works without a Docker daemon.

### Scheduled tasks

`PATCH /automations/:id` edits name, prompt, agent, project, cron or runAt, timezone, retryLimit, notifyUrl, status, and threadMode. Setting cron clears the old runAt (and vice versa); nullable projectId/notifyUrl clear those settings. `POST /automations/:id/run` runs immediately, including paused tasks, without changing the next scheduled run. `GET /automations/preview?cron=0%209%20*%20*%201-5&timezone=UTC` returns `nextRuns` (five ISO timestamps) and a description. Timezones are IANA identifiers; the preview handles daylight saving time.

Scheduled runs appear as tagged threads in the workspace. `NEW_THREAD_EACH_RUN` is the default; `SAME_THREAD` keeps the conversation across runs. Changing the task's project starts a different thread. Retries stay in the initial run's thread, with `retryLimit` counting additional attempts after the initial execution; zero disables retries. Completed and cancelled executions are never retried. Editing a one-time schedule removes its old pending job, and workers ignore stale dispatches.

### Custom agents

`GET /agent-templates` returns five starting points with prompts, suggested tools, and limits. Agents accept optional `description`, `templateKey`, and `defaultProjectId`. `POST /agents/:id/duplicate` copies configuration and accepts an optional `name`; executions and history are not copied. Creating an agent, changing its model/credential, or duplicating it validates the model against that credential's provider catalog. The provider must be reachable for those operations.

`GET /tools` preserves the existing `tools: string[]` response and adds `definitions: [{ name, description, risk }]`. `GET /tools?format=details` also returns the descriptors in `tools`. Shell is `high` risk; file writes are `medium`; reads and Git inspection are `low`. Templates suggest tools but grant no implicit access: only an agent's explicit enabledTools allowlist authorizes execution.

### Upgrading

Run `pnpm prisma:generate`, `pnpm prisma:deploy`, and `pnpm build` before restarting the API and worker. The projects/threads migration is additive; the original init migration is unchanged. Rebuild `Dockerfile.app` (Git is now required) and `Dockerfile.tools` if used. For the hosted-service Docker setup, run `docker compose -f compose.cloud.yaml up -d --build` after applying migrations. API and worker need the same workspace volume. Existing direct `/executions` calls and SSE event types remain supported.

All routes except `/health`, `/ready`, `/auth/register`, and `/auth/login` require `Authorization: Bearer <JWT>`. Create a credential before an agent. An agent has its own prompt, model, tool allowlist, limits, and workspace. POST `/executions` with `{ "agentId": "...", "input": "..." }`; GET `/executions/:id/events` streams persisted and live SSE events with `Last-Event-ID` support. POST `/executions/:id/cancel` requests cancellation. Automations use IANA time zones and a five-field cron expression or `runAt` ISO timestamp.

## Operational limits

Cost estimates require per-model input/output prices configured on the agent; provider quota and rate-limit information is returned only when exposed by the provider. Tool approval policy is deny by default through each agent's tool allowlist. The workspace path is validated on every filesystem operation. For stronger tenant isolation, deploy workers in separate containers per tenant and mount only that tenant's workspace.
