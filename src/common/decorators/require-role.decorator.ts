import { SetMetadata } from '@nestjs/common';

export const REQUIRE_ROLE_KEY = 'require_role_key';

/**
 * Marca un controller/handler como restringido a uno o más roles
 * específicos (por nombre — ver limitación conocida en CLAUDE.md regla 13:
 * `roles` todavía no tiene permisos granulares, se valida por nombre).
 * `RoleGuard` lee este metadato y compara contra `request.user.role`
 * (seteado por `AuthGuard`, que debe correr antes en la cadena de guards).
 *
 * @param roles nombres de rol permitidos (ej. 'Administrador')
 */
export const RequireRole = (...roles: string[]) =>
  SetMetadata(REQUIRE_ROLE_KEY, roles);
