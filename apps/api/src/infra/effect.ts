/** El puente entre los servicios Effect y el código de promesas. */
import { Cause, Effect, Exit } from 'effect';
import type { ApiError } from '../http/api-error';
import { DatabaseError, unwrapDrizzleError } from './database/errors';
import type { InvalidContextIdError } from './database/tenant-db';

/** Lo que puede fallar en un servicio del dominio. */
export type ServiceError = ApiError | DatabaseError | InvalidContextIdError;

/**
 * El error original de una causa: el `ApiError` del dominio o, si falló la base,
 * el de PostgreSQL sin los parámetros de la consulta.
 */
export function originalError<E>(cause: Cause.Cause<E>): unknown {
  const error = Cause.squash(cause);
  return unwrapDrizzleError(
    error instanceof DatabaseError ? error.cause : error,
  );
}

/**
 * Ejecuta un servicio desde una ruta, un comando o un trabajo. Rechaza con el
 * error original.
 */
export async function runDomain<A, E>(effect: Effect.Effect<A, E>): Promise<A> {
  const exit = await Effect.runPromiseExit(effect);
  if (Exit.isSuccess(exit)) return exit.value;
  throw originalError(exit.cause);
}
