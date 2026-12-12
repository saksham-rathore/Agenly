import { expect, it } from 'vitest';

it('encrypts credentials and rejects a tampered ciphertext', async () => {
  Object.assign(process.env, { DATABASE_URL: 'postgresql://localhost/test', REDIS_URL: 'redis://localhost:6379', JWT_SECRET: 'a'.repeat(32), ENCRYPTION_KEY: '11'.repeat(32), WORKSPACE_ROOT: './workspaces' });
  const { encrypt, decrypt, issueToken, verifyToken } = await import('../src/security.js');
  const ciphertext = encrypt('secret-key');
  expect(ciphertext).not.toContain('secret-key');
  expect(decrypt(ciphertext)).toBe('secret-key');
  const corrupted = Buffer.from(ciphertext, 'base64'); corrupted[corrupted.length - 1]! ^= 1;
  expect(() => decrypt(corrupted.toString('base64'))).toThrow();
  expect(await verifyToken(await issueToken('user-1'))).toBe('user-1');
});
