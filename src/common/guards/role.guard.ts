import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { REQUIRE_ROLE_KEY } from '../decorators/require-role.decorator';

/**
 * Guard genérico y reusable, mismo espíritu que `ModuleEnabledGuard`: si el
 * handler/controller no tiene `@RequireRole(...)`, deja pasar la request
 * (no toda ruta autenticada necesita restricción de rol). Si lo tiene,
 * exige que `request.user.role` (seteado por `AuthGuard`, que debe ir
 * *antes* en `@UseGuards(AuthGuard, RoleGuard)`) esté en la lista permitida.
 */
@Injectable()
export class RoleGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const allowedRoles = this.reflector.getAllAndOverride<string[] | undefined>(
      REQUIRE_ROLE_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!allowedRoles || allowedRoles.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest<Request>();
    const userRole = request.user?.role;

    if (!userRole || !allowedRoles.includes(userRole)) {
      throw new ForbiddenException(
        `Esta acción requiere uno de estos roles: ${allowedRoles.join(', ')}.`,
      );
    }

    return true;
  }
}
