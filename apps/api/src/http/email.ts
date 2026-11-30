import { isEmail } from 'class-validator';

/** El máximo que admite la restricción `*_email_normalized_check`. */
export const MAX_EMAIL_LENGTH = 254;

/**
 * La forma en que se guardan y comparan los correos (la exige la restricción
 * `users_email_normalized_check`): sin espacios en los bordes y en minúsculas.
 */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * Una sola dirección a la que se puede enviar un correo.
 *
 * @returns La dirección normalizada, o `null` si no es válida.
 */
export function parseEmail(value: string): string | null {
  const email = normalizeEmail(value);
  return email.length <= MAX_EMAIL_LENGTH && isEmail(email) ? email : null;
}
