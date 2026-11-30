/** Errores de PostgreSQL que la api traduce a un código propio. */
const UNIQUE_VIOLATION = '23505';

/** Indica si el error viene de esa restricción o índice único. */
export function isUniqueViolation(error: unknown, constraint: string): boolean {
  const failure = (error ?? {}) as { code?: unknown; constraint?: unknown };
  return failure.code === UNIQUE_VIOLATION && failure.constraint === constraint;
}
