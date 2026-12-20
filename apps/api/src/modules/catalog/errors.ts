/** Errores y controles que comparten los servicios del catálogo. */
import type { BusinessContext } from '../../http/routes';
import { canManageCatalog, uuidSchema } from '@app/utils';
import { Effect } from 'effect';
import { apiError } from '../../http/api-error';

export function categoryNotFound() {
  return apiError(404, 'CATEGORY_NOT_FOUND', 'No encontramos esa categoría.');
}

export function itemNotFound() {
  return apiError(
    404,
    'ITEM_NOT_FOUND',
    'No encontramos ese producto o servicio.',
  );
}

/** Un id de la ruta que no es un UUID no existe: nunca llega a la base. */
export function isUuid(value: string): boolean {
  return uuidSchema.safeParse(value).success;
}

/**
 * El catálogo general lo cambia quien puede administrarlo en todos los locales
 * (D3). Con un cajero activo cuentan sus roles y los locales de su membresía,
 * no el del equipo (D4). Va dentro de `write`, con el acceso ya repetido.
 */
export function requireCatalogManager(current: BusinessContext) {
  return canManageCatalog({
    roles: current.roles,
    storeIds: current.membershipStoreIds,
  })
    ? Effect.void
    : Effect.fail(
        apiError(
          403,
          'FORBIDDEN_ROLE',
          'Solo quien administra todos los locales puede cambiar el catálogo.',
        ),
      );
}
