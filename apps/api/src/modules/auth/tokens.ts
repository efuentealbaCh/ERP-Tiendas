import { createHash, randomBytes } from 'node:crypto';
import { errors, jwtVerify, SignJWT } from 'jose';
import { ACCESS_TOKEN_TTL_SECONDS } from './session-policy';

const ALGORITHM = 'HS256';
// Otro tipo de token firmado con el mismo secreto no sirve como acceso.
const TYPE = 'at+jwt';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface AccessClaims {
  readonly userId: string;
  readonly sessionId: string;
}

const isUuid = (value: unknown): value is string =>
  typeof value === 'string' && UUID.test(value);

/**
 * Token de acceso: solo dice quién es y de qué sesión. No lleva roles ni
 * negocios: la api lee la sesión y los permisos en cada solicitud.
 */
export class AccessTokens {
  private readonly key: Uint8Array;

  constructor(secret: string) {
    this.key = new TextEncoder().encode(secret);
  }

  sign({ userId, sessionId }: AccessClaims): Promise<string> {
    const issuedAt = Math.floor(Date.now() / 1_000);
    return new SignJWT({ sid: sessionId })
      .setProtectedHeader({ alg: ALGORITHM, typ: TYPE })
      .setSubject(userId)
      .setIssuedAt(issuedAt)
      .setExpirationTime(issuedAt + ACCESS_TOKEN_TTL_SECONDS)
      .sign(this.key);
  }

  /** @returns `null` si el token no es válido o ya venció. */
  async verify(token: string): Promise<AccessClaims | null> {
    try {
      const { payload } = await jwtVerify(token, this.key, {
        // Fijo: el token no elige con qué algoritmo se verifica.
        algorithms: [ALGORITHM],
        typ: TYPE,
        requiredClaims: ['sub', 'sid', 'iat', 'exp'],
      });
      const { sub, sid } = payload;
      if (!isUuid(sub) || !isUuid(sid)) return null;
      return { userId: sub, sessionId: sid };
    } catch (error) {
      if (error instanceof errors.JOSEError) return null;
      throw error;
    }
  }
}

/** Solo el hash llega a la base: basta SHA-256 porque el token es aleatorio. */
export function hashRefreshToken(token: string): Buffer {
  return createHash('sha256').update(token).digest();
}

/** 32 bytes aleatorios en base64url. */
export function createRefreshToken(): { token: string; hash: Buffer } {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: hashRefreshToken(token) };
}

/**
 * Los enlaces de un solo uso y las invitaciones usan secretos de la misma forma:
 * 32 bytes aleatorios, y en la base solo su SHA-256.
 */
export const createSecretToken = createRefreshToken;
export const hashSecretToken = hashRefreshToken;
