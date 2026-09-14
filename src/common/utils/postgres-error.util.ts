import { QueryFailedError } from 'typeorm';

// Códigos de error SQLSTATE de Postgres relevantes para este proyecto —
// ver https://www.postgresql.org/docs/current/errcodes-appendix.html.
export const POSTGRES_ERROR_CODES = {
  UNIQUE_VIOLATION: '23505',
  FOREIGN_KEY_VIOLATION: '23503',
  LOCK_NOT_AVAILABLE: '55P03',
} as const;

/**
 * Extrae el código SQLSTATE de un error lanzado por el driver `pg` a través
 * de TypeORM. Centraliza la detección (antes duplicada con dos estilos de
 * type-narrowing distintos entre `UsersService`/`RolesService` y
 * `BusinessConfigService`) para que un futuro chequeo de otro código
 * (ej. `23503` en otro módulo) reuse la misma función en vez de
 * reinventarla.
 */
export function getPostgresErrorCode(error: unknown): string | undefined {
  if (error instanceof QueryFailedError) {
    return (error as QueryFailedError & { code?: string }).code;
  }
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    return typeof code === 'string' ? code : undefined;
  }
  return undefined;
}
