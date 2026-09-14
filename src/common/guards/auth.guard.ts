import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Request } from 'express';
import { ACCESS_TOKEN_COOKIE } from '../../modules/auth/auth.constants';
import { AuthService } from '../../modules/auth/auth.service';
import { assertCsrf } from '../utils/csrf.util';

/**
 * Guard de autenticación para rutas de empleados (distinto de
 * `AdminKeyGuard`, que sigue siendo solo para `/admin`). Lee el access
 * token JWT de la cookie httpOnly, lo valida, y adjunta sus claims a
 * `request.user` para que `@CurrentUser()` los lea.
 *
 * También aplica la protección CSRF que el uso de cookies httpOnly exige
 * (patrón double-submit): en cualquier método que no sea de solo lectura,
 * el header `X-CSRF-Token` debe coincidir con la cookie `csrf_token`
 * (no-httpOnly, legible por el frontend). Un sitio malicioso puede hacer
 * que el navegador mande la cookie httpOnly automáticamente, pero no puede
 * leer `csrf_token` para reproducirla en el header — ahí está la defensa.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly authService: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();

    const accessToken = request.cookies?.[ACCESS_TOKEN_COOKIE] as
      string | undefined;
    if (!accessToken) {
      throw new UnauthorizedException('No hay sesión activa.');
    }

    try {
      request.user = await this.authService.verifyAccessToken(accessToken);
    } catch {
      throw new UnauthorizedException('Sesión inválida o expirada.');
    }

    assertCsrf(request);

    return true;
  }
}
