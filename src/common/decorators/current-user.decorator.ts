import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { Request } from 'express';
import { AccessTokenPayload } from '../../modules/auth/types/access-token-payload.interface';

/**
 * Extrae el usuario logueado (claims del access token) seteado por
 * `AuthGuard` en `request.user`. Usar solo en rutas protegidas con
 * `@UseGuards(AuthGuard)` — si el guard no corrió, `request.user` es
 * `undefined` y este decorador devuelve `undefined` sin fallar (el guard
 * ya es quien garantiza que la ruta no se sirva sin sesión válida).
 */
export const CurrentUser = createParamDecorator(
  (
    _data: unknown,
    context: ExecutionContext,
  ): AccessTokenPayload | undefined => {
    const request = context.switchToHttp().getRequest<Request>();
    return request.user;
  },
);
