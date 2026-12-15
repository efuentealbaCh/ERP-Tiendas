import { DrizzleQueryError } from 'drizzle-orm/errors';
import { Data, Effect } from 'effect';

export class DatabaseError extends Data.TaggedError('DatabaseError')<{
  readonly cause: unknown;
}> {}

/**
 * El error de PostgreSQL sin la envoltura de Drizzle, que copia en el mensaje y
 * en la traza la consulta y sus parámetros (correos, hashes) y acabaría en los
 * registros. Sin causa no se conserva nada de la envoltura.
 */
export function unwrapDrizzleError(error: unknown): unknown {
  let current = error;
  while (current instanceof DrizzleQueryError) {
    current = current.cause ?? new Error('Database query failed');
  }
  return current;
}

/** Una consulta como Effect: su fallo es un `DatabaseError` sin parámetros. */
export function dbEffect<A>(
  thunk: () => Promise<A>,
): Effect.Effect<A, DatabaseError> {
  return Effect.tryPromise({
    try: thunk,
    catch: (error) => new DatabaseError({ cause: unwrapDrizzleError(error) }),
  });
}

/**
 * Traduce la violación de esa restricción única a un error del dominio. Se
 * pueden encadenar varias: cada una deja pasar los demás errores.
 */
export const onUniqueViolation =
  <Conflict>(constraint: string, conflict: () => Conflict) =>
  <A, E, R>(write: Effect.Effect<A, E, R>): Effect.Effect<A, E | Conflict, R> =>
    Effect.mapError(write, (error) =>
      isUniqueViolation(error, constraint) ? conflict() : error,
    );

function postgresError(
  error: unknown,
): { code?: unknown; constraint?: unknown } | undefined {
  const seen = new Set<object>();
  while (typeof error === 'object' && error !== null && !seen.has(error)) {
    seen.add(error);
    const current = error as {
      code?: unknown;
      constraint?: unknown;
      cause?: unknown;
    };
    if (typeof current.code === 'string') return current;
    error = current.cause;
  }
  return undefined;
}

export function pgErrorCode(error: unknown): string | undefined {
  const code = postgresError(error)?.code;
  return typeof code === 'string' ? code : undefined;
}

/** Indica si el error viene de esa restricción o índice único. */
export function isUniqueViolation(error: unknown, constraint: string): boolean {
  const failure = postgresError(error);
  return failure?.code === '23505' && failure.constraint === constraint;
}
