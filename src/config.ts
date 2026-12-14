import { z } from 'zod';

const schema = z.object({
  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().url(),
  JWT_SECRET: z.string().min(32),
  ENCRYPTION_KEY: z.string().regex(/^[0-9a-fA-F]{64}$/),
  WORKSPACE_ROOT: z.string().min(1),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  PUBLIC_BASE_URL: z.string().url().optional(),
  NOTIFICATION_ALLOWED_HOSTS: z.string().default(''),
  CUSTOM_PROVIDER_ALLOWED_HOSTS: z.string().default(''),
  GITHUB_ALLOWED_HOSTS: z.string().default('github.com'),
  GITHUB_GIT_TIMEOUT_SECONDS: z.coerce.number().int().min(1).max(3600).default(120),
  GITHUB_MAX_REPO_MB: z.coerce.number().int().min(1).max(10240).default(512),
});

export const config = schema.parse(process.env);
