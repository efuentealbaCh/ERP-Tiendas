import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Request } from 'express';
import { assertCsrf } from '../utils/csrf.util';

/**
 * Verificación CSRF standalone, para rutas que mutan estado a partir de una
 * cookie pero deliberadamente no pasan por `AuthGuard` — hoy solo
 * `POST /auth/refresh` (un refresh legítimo ocurre justo cuando el access
 * token ya expiró, así que `AuthGuard` no puede exigirlo ahí). El resto de
 * las rutas mutantes autenticadas usan `AuthGuard`, que ya incluye este
 * mismo chequeo.
 */
@Injectable()
export class CsrfGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    assertCsrf(request);
    return true;
  }
}
