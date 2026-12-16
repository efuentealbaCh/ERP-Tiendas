import { decodeCursor, encodeCursor } from '../../http/cursor';

/**
 * Cursor del catálogo (D10): el `sort_key` que la base devolvió en la última
 * fila y su id. La página siguiente filtra `(sort_key, id) > (…)`.
 */
export interface CatalogPosition {
  readonly sortKey: string;
  readonly id: string;
}

/** Holgado: un nombre de 120 caracteres da como mucho 240 (la ñ ocupa dos). */
const SORT_KEY_MAX = 400;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function encodeCatalogCursor({ sortKey, id }: CatalogPosition): string {
  return encodeCursor([sortKey, id]);
}

/** @returns `null` si el texto no es un cursor entregado por la api. */
export function decodeCatalogCursor(cursor: string): CatalogPosition | null {
  const pair = decodeCursor(cursor);
  if (!pair) return null;
  const [sortKey, id] = pair;
  return sortKey.length > 0 &&
    sortKey.length <= SORT_KEY_MAX &&
    !sortKey.includes('\0') &&
    UUID.test(id)
    ? { sortKey, id }
    : null;
}
