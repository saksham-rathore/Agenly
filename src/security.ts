import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';
import { config } from './config.js';

const key = Buffer.from(config.ENCRYPTION_KEY, 'hex');
const jwtKey = new TextEncoder().encode(config.JWT_SECRET);

export function encrypt(value: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString('base64');
}

export function decrypt(value: string): string {
  const data = Buffer.from(value, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12));
  decipher.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString('utf8');
}

export async function issueToken(userId: string): Promise<string> {
  return new SignJWT({ sub: userId }).setProtectedHeader({ alg: 'HS256' }).setIssuedAt().setExpirationTime('7d').sign(jwtKey);
}

export async function verifyToken(token: string): Promise<string> {
  const { payload } = await jwtVerify(token, jwtKey, { algorithms: ['HS256'] });
  if (!payload.sub) throw new Error('Missing token subject');
  return payload.sub;
}
