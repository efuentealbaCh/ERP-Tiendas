import { ForbiddenException } from '@nestjs/common';
import { Request } from 'express';
import { CSRF_COOKIE, CSRF_HEADER } from '../../modules/auth/auth.constants';

// Métodos que no mutan estado — no requieren el header CSRF de
// doble-submit. CSRF solo importa donde hay un efecto secundario que un
// sitio malicioso podría disparar aprovechando que el navegador manda
// cookies automáticamente.
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Verifica el patrón CSRF de doble-submit cookie (ver `auth.constants.ts`):
 * el header `X-CSRF-Token` debe coincidir con la cookie `csrf_token`
 * (no-httpOnly). Compartido por `AuthGuard` (rutas normales, que además
 * exigen access token válido) y `CsrfGuard` (rutas como `/auth/refresh`
 * que deliberadamente NO pasan por `AuthGuard` — un refresh legítimo se
 * hace justo cuando el access token ya expiró) para no duplicar la lógica
 * entre ambos.
 */
export function assertCsrf(request: Request): void {
  if (SAFE_METHODS.has(request.method)) {
    return;
  }

  const cookieToken = request.cookies?.[CSRF_COOKIE] as string | undefined;
  const headerToken = request.headers[CSRF_HEADER];

  if (
    !cookieToken ||
    typeof headerToken !== 'string' ||
    headerToken !== cookieToken
  ) {
    throw new ForbiddenException('Token CSRF inválido o ausente.');
  }
}
