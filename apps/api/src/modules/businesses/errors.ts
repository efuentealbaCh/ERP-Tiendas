/** Errores que comparten los controles de acceso y los servicios del negocio. */
import { apiError } from '../../http/api-error';

/** También para quien no es miembro: no se puede probar si un negocio existe. */
export function businessNotFound() {
  return apiError(404, 'BUSINESS_NOT_FOUND', 'No encontramos ese negocio.');
}

export function storeNotFound() {
  return apiError(404, 'STORE_NOT_FOUND', 'No encontramos ese local.');
}
