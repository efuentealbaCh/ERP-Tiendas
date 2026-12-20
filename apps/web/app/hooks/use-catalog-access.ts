import { useBusiness } from '@/lib/business';
import { catalogAccess } from '@/lib/catalog';

/**
 * Qué puede cambiar la persona en el catálogo. `locked` es el negocio
 * suspendido: se consulta, pero los botones que escriben van deshabilitados.
 */
export function useCatalogAccess() {
  const { membership, cashier, readOnly } = useBusiness();
  return {
    ...catalogAccess({
      roles: membership.roles,
      storeIds: membership.storeIds,
      cashier,
    }),
    locked: readOnly,
  };
}
