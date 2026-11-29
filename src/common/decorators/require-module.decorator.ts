import { SetMetadata } from '@nestjs/common';

export const REQUIRE_MODULE_KEY = 'require_module_key';

/**
 * Marca un controller/handler como perteneciente a un módulo de vertical
 * configurable. `ModuleEnabledGuard` lee este metadato y bloquea la ruta
 * si `business_modules.enabled = false` para ese `moduleKey`.
 *
 * @param moduleKey clave del módulo en `business_modules` (ej. 'appointments', 'cash_register', 'purchases')
 */
export const RequireModule = (moduleKey: string) =>
  SetMetadata(REQUIRE_MODULE_KEY, moduleKey);
