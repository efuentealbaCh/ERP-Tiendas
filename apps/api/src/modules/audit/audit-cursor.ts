import { Effect } from 'effect';
import { apiError } from '../../http/api-error';

/**
 * Cursor del registro: el instante y el id de la última entrada entregada. El
 * instante va como texto con microsegundos, que una fecha de JavaScript perdería.
 */
export interface AuditPosition {
  /** `AAAA-MM-DDTHH:MM:SS.ffffffZ`. */
  readonly at: string;
  readonly id: string;
}

const AT = /^[1-9]\d{3}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function encodeAuditCursor({ at, id }: AuditPosition): string {
  return Buffer.from(JSON.stringify([at, id])).toString('base64url');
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
export function decodeAuditCursor(cursor: string): AuditPosition | null {
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
  if (!Array.isArray(value) || value.length !== 2) return null;
  const [at, id] = value as unknown[];
  if (typeof at !== 'string' || typeof id !== 'string') return null;
  return isInstant(at) && UUID.test(id) ? { at, id } : null;
}

/**
 * La posición de la que sigue una página, o `null` en la primera. Falla con 400
 * `VALIDATION_FAILED` si el cursor no es válido.
 */
export function cursorPosition(cursor: string | undefined) {
  if (cursor === undefined) return Effect.succeed(null);
  const position = decodeAuditCursor(cursor);
  if (!position) {
    return Effect.fail(
      apiError(400, 'VALIDATION_FAILED', 'Revisa los datos enviados.', {
        fields: [{ path: 'cursor', message: 'No es un cursor válido.' }],
      }),
    );
  }
  return Effect.succeed(position);
}
