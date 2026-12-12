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
});

export const config = schema.parse(process.env);
