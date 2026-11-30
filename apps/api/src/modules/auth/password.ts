/** Reglas y hash de las claves (diseño de la fase 1, sección 6.3 y D3). */
import { randomBytes } from 'node:crypto';
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  type WeakPasswordDetails,
} from '@app/types';
import { argon2id, hash, verify } from 'argon2';
import { apiError } from '../../http/api-error';
import { COMMON_PASSWORDS } from './common-passwords';

/**
 * La misma clave escrita desde otro teclado puede llegar compuesta de otra
 * forma: se unifica antes de medirla y de calcular el hash.
 */
function normalizePassword(password: string): string {
  return password.normalize('NFKC');
}

/** Para comparar sin mayúsculas ni espacios de más. */
function fold(text: string): string {
  return normalizePassword(text).toLowerCase().replace(/\s+/g, ' ').trim();
}

const COMMON = new Set(COMMON_PASSWORDS.map(fold));

const RUNS = ['0123456789', 'abcdefghijklmnopqrstuvwxyz'].flatMap((run) => {
  // Varias vueltas: `…89012…` también es una secuencia.
  const cycle = run.repeat(Math.ceil(PASSWORD_MAX_LENGTH / run.length) + 1);
  return [cycle, [...cycle].reverse().join('')];
});

/** Un trozo de hasta 4 caracteres repetido, o una secuencia seguida. */
function isPredictable(password: string): boolean {
  const characters = [...password];
  const repeats = [1, 2, 3, 4].some((size) =>
    characters.every((character, i) => character === characters[i % size]),
  );
  return repeats || RUNS.some((run) => run.includes(password));
}

/**
 * Comprueba una clave nueva. No hay reglas de mayúsculas ni de símbolos.
 *
 * @returns Por qué se rechaza, o `null` si sirve.
 */
export function checkNewPassword(
  password: string,
  identity: { readonly email: string; readonly name: string },
): WeakPasswordDetails['reason'] | null {
  const length = [...normalizePassword(password)].length;
  if (length < PASSWORD_MIN_LENGTH) return 'too_short';
  if (length > PASSWORD_MAX_LENGTH) return 'too_long';

  const folded = fold(password);
  if (folded === fold(identity.email) || folded === fold(identity.name)) {
    return 'contains_identity';
  }
  if (COMMON.has(folded) || isPredictable(folded)) return 'common';
  return null;
}

const WEAK_PASSWORD_MESSAGES = {
  too_short: 'La clave es muy corta. Usa una frase de al menos 15 caracteres.',
  too_long: 'La clave es demasiado larga.',
  common: 'Esa clave es muy fácil de adivinar. Elige otra.',
  contains_identity: 'La clave no puede ser tu correo ni tu nombre.',
} as const;

/** @throws {ApiError} 400 `WEAK_PASSWORD` con `details.reason`. */
export function assertStrongPassword(
  password: string,
  identity: { readonly email: string; readonly name: string },
): void {
  const reason = checkNewPassword(password, identity);
  if (reason) {
    throw apiError(400, 'WEAK_PASSWORD', WEAK_PASSWORD_MESSAGES[reason], {
      reason,
    });
  }
}

/** El mínimo de OWASP para argon2id. Quedan en el hash: se pueden subir. */
const ARGON2_OPTIONS = {
  type: argon2id,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
} as const;

export class PasswordHasher {
  /** Hash de una clave que nadie conoce, listo desde el arranque. */
  private readonly decoy: Promise<string>;

  constructor() {
    this.decoy = this.hash(randomBytes(32).toString('base64'));
    // Solo evita un rechazo sin manejar: el error vuelve a salir al usarlo.
    this.decoy.catch(() => undefined);
  }

  hash(password: string): Promise<string> {
    return hash(normalizePassword(password), ARGON2_OPTIONS);
  }

  /**
   * @param stored `null` si no hay cuenta: se verifica igual contra otro hash,
   * para que la respuesta tarde lo mismo, y el resultado es `false`.
   */
  async verify(stored: string | null, password: string): Promise<boolean> {
    const matches = await verify(
      stored ?? (await this.decoy),
      normalizePassword(password),
    );
    return stored !== null && matches;
  }
}
