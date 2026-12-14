import { describe, expect, it } from 'bun:test';
import { createHash } from 'node:crypto';
import { createSecretToken, hashSecretToken } from './secret-token';

describe('secret tokens', () => {
  it('are 32 random bytes in base64url, stored as their SHA-256', () => {
    const first = createSecretToken();
    const second = createSecretToken();

    expect(first.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(first.token).not.toBe(second.token);
    expect(first.hash).toEqual(
      createHash('sha256').update(first.token).digest(),
    );
    expect(hashSecretToken(first.token)).toEqual(first.hash);
  });
});
