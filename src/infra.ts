import { PrismaClient } from '@prisma/client';
import { Redis } from 'ioredis';
import { Queue } from 'bullmq';
import { config } from './config.js';

export const db = new PrismaClient();
export const redis = new Redis(config.REDIS_URL, { maxRetriesPerRequest: null });
export const publisher = new Redis(config.REDIS_URL, { maxRetriesPerRequest: null });
export const executionQueue = new Queue('executions', { connection: redis });
export const automationQueue = new Queue('automations', { connection: redis });
export const projectQueue = new Queue('projects', { connection: redis });
