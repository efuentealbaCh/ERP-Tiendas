import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { BusinessConfigService } from '../../modules/business-config/business-config.service';
import { REQUIRE_MODULE_KEY } from '../decorators/require-module.decorator';

/**
 * Guard genérico y reusable: bloquea el acceso a rutas de un módulo de
 * vertical (agenda, caja, compras, etc.) si `business_modules.enabled`
 * es `false` para el `moduleKey` declarado con `@RequireModule('key')`.
 *
 * Si el handler/controller no tiene `@RequireModule`, deja pasar la
 * request (no todos los recursos protegidos son módulos configurables).
 */
@Injectable()
export class ModuleEnabledGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly businessConfigService: BusinessConfigService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const moduleKey = this.reflector.getAllAndOverride<string | undefined>(
      REQUIRE_MODULE_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!moduleKey) {
      return true;
    }

    const enabled = await this.businessConfigService.isModuleEnabled(moduleKey);
    if (!enabled) {
      throw new ForbiddenException(
        `El módulo '${moduleKey}' no está habilitado para este negocio.`,
      );
    }

    return true;
  }
}
