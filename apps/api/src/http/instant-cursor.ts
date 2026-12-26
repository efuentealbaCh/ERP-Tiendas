import { decodeCursor, encodeCursor } from './cursor';

/**
 * Cursor de las listas por fecha: el instante y el id de la última fila
 * entregada. El instante va como texto con microsegundos, que una fecha de
 * JavaScript perdería.
 */
export interface InstantPosition {
  /** `AAAA-MM-DDTHH:MM:SS.ffffffZ`. */
  readonly at: string;
  readonly id: string;
}

const AT = /^[1-9]\d{3}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function encodeInstantCursor({ at, id }: InstantPosition): string {
  return encodeCursor([at, id]);
}

/** Un instante que no existe (30 de febrero) haría fallar la consulta. */
function isInstant(at: string): boolean {
  if (!AT.test(at)) return false;
  const seconds = at.slice(0, 19);
  const time = Date.parse(`${seconds}Z`);
  return (
    !Number.isNaN(time) && new Date(time).toISOString().startsWith(seconds)
  );
}

/** @returns `null` si el texto no es un cursor entregado por la api. */
export function decodeInstantCursor(cursor: string): InstantPosition | null {
  const pair = decodeCursor(cursor);
  if (!pair) return null;
  const [at, id] = pair;
  return isInstant(at) && UUID.test(id) ? { at, id } : null;
}
