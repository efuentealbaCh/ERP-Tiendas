import { createHash, randomBytes } from 'node:crypto';

/** Solo el hash llega a la base: basta SHA-256 porque el token es aleatorio. */
export function hashSecretToken(token: string): Buffer {
  return createHash('sha256').update(token).digest();
}

/**
 * Los enlaces de un solo uso y las invitaciones usan secretos de la misma
 * forma: 32 bytes aleatorios en base64url, y en la base solo su SHA-256.
 */
export function createSecretToken(): { token: string; hash: Buffer } {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: hashSecretToken(token) };
}
