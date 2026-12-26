/**
 * Lo último que se vio de una consulta de solo lectura, para mostrarlo al
 * instante al volver a una pantalla mientras se pide de nuevo. Vive en memoria y
 * se borra al cambiar de cuenta. No es para formularios: editar sobre una
 * revisión vieja termina en un conflicto.
 */
const MAX_ENTRIES = 60;
const entries = new Map<string, unknown>();

export const readCache = <T>(key: string) => entries.get(key) as T | undefined;

export function writeCache(key: string, value: unknown): void {
  entries.delete(key);
  entries.set(key, value);
  if (entries.size > MAX_ENTRIES) {
    entries.delete(entries.keys().next().value!);
  }
}

export const clearCache = () => entries.clear();
