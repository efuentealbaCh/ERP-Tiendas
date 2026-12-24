/**
 * Negocio y local elegidos. En `localStorage` solo se guardan ids: nunca tokens
 * ni datos del negocio. La api vuelve a comprobar el acceso en cada solicitud.
 */
export const BUSINESS_KEY = 'erp.businessId';
export const storeKey = (businessId: string) => `erp.storeId.${businessId}`;

export const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>;

/** @returns El almacenamiento del navegador, o `null` si está bloqueado. */
export function browserStorage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    // Leer la propiedad lanza si el navegador bloquea el almacenamiento.
    return null;
  }
}

export function readSelection(
  storage: Storage | null,
  key: string,
): string | null {
  try {
    const value = storage?.getItem(key);
    return value && UUID.test(value) ? value : null;
  } catch {
    // Sin almacenamiento se elige el primero disponible.
    return null;
  }
}

export function writeSelection(
  storage: Storage | null,
  key: string,
  id: string,
): void {
  if (!UUID.test(id)) return;
  try {
    storage?.setItem(key, id);
  } catch {
    // La elección sigue valiendo en esta pestaña; solo no se recordará.
  }
}

/** El elegido si sigue disponible; si no, el primero. */
export function pickById<T>(
  items: readonly T[],
  idOf: (item: T) => string,
  chosen: string | null,
): T | null {
  return items.find((item) => idOf(item) === chosen) ?? items[0] ?? null;
}
