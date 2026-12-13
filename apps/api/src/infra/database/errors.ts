import { Data } from 'effect';

export class DatabaseError extends Data.TaggedError('DatabaseError')<{
  readonly cause: unknown;
}> {}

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
