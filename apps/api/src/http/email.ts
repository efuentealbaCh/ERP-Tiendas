/**
 * La forma en que se guardan y comparan los correos (la exige la restricción
 * `users_email_normalized_check`): sin espacios en los bordes y en minúsculas.
 */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}
