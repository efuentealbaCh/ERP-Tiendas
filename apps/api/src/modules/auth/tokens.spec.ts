import { describe, expect, it } from 'bun:test';
import { createHash } from 'node:crypto';
import { SignJWT, UnsecuredJWT } from 'jose';
import { AccessTokens, createRefreshToken, hashRefreshToken } from './tokens';

const SECRET = 'unit-test-secret-of-at-least-32-chars';
const USER = '0193f1a2-0000-7000-8000-000000000001';
const SESSION = '0193f1a2-0000-7000-8000-000000000002';

const tokens = new AccessTokens(SECRET);

function forge(
  claims: Record<string, unknown>,
  {
    alg = 'HS256',
    typ = 'at+jwt',
    secret = SECRET,
    expiresIn = '5m' as string | null,
  } = {},
) {
  const jwt = new SignJWT(claims)
    .setProtectedHeader({ alg, typ })
    .setIssuedAt();
  if (expiresIn !== null) jwt.setExpirationTime(expiresIn);
  return jwt.sign(new TextEncoder().encode(secret));
}

const claims = { sub: USER, sid: SESSION };

describe('AccessTokens', () => {
  // Sin esto, los rechazos podrían pasar porque la falsificación está mal armada.
  it('accepts a well-formed token made by hand', async () => {
    await expect(tokens.verify(await forge(claims))).resolves.toEqual({
      userId: USER,
      sessionId: SESSION,
    });
  });

  it('only carries the person, the session and the times', async () => {
    const token = await tokens.sign({ userId: USER, sessionId: SESSION });
    const [header, payload] = token
      .split('.')
      .slice(0, 2)
      .map((part) => JSON.parse(Buffer.from(part, 'base64url').toString()));

    expect(header).toEqual({ alg: 'HS256', typ: 'at+jwt' });
    expect(Object.keys(payload).sort()).toEqual(['exp', 'iat', 'sid', 'sub']);
    expect(payload.exp - payload.iat).toBe(900);
    await expect(tokens.verify(token)).resolves.toEqual({
      userId: USER,
      sessionId: SESSION,
    });
  });

  it.each<[string, () => Promise<string>]>([
    ['another secret', () => forge(claims, { secret: 'x'.repeat(40) })],
    // Con la misma clave: solo el algoritmo fijado lo rechaza.
    [
      'another algorithm',
      () => forge(claims, { alg: 'HS384', secret: SECRET.padEnd(48, '!') }),
    ],
    [
      'no signature',
      async () => new UnsecuredJWT(claims).setExpirationTime('5m').encode(),
    ],
    ['an expired token', () => forge(claims, { expiresIn: '-1s' })],
    ['no expiry', () => forge(claims, { expiresIn: null })],
    ['no session', () => forge({ sub: USER })],
    ['a session that is not a UUID', () => forge({ sub: USER, sid: 'x' })],
    ['a person that is not a UUID', () => forge({ sub: 'x', sid: SESSION })],
    ['another type of token', () => forge(claims, { typ: 'JWT' })],
    ['garbage', async () => 'not-a-token'],
  ])('rejects %s', async (_case, make) => {
    await expect(tokens.verify(await make())).resolves.toBeNull();
  });

  it('rejects another algorithm even when the key would fit', async () => {
    const long = SECRET.padEnd(64, '!');
    const token = await forge(claims, { alg: 'HS512', secret: long });

    await expect(new AccessTokens(long).verify(token)).resolves.toBeNull();
  });
});

describe('refresh tokens', () => {
  it('are 32 random bytes in base64url, stored as their SHA-256', () => {
    const first = createRefreshToken();
    const second = createRefreshToken();

    expect(first.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(first.token).not.toBe(second.token);
    expect(first.hash).toEqual(
      createHash('sha256').update(first.token).digest(),
    );
    expect(hashRefreshToken(first.token)).toEqual(first.hash);
  });
});
