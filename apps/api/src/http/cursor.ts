import { Effect } from 'effect';
import { ApiError, apiError } from './api-error';

/**
 * Cursores opacos de las listas paginadas: `base64url` de un par JSON con la
 * clave de orden y el id de la última fila entregada. Cada lista valida su par.
 */
export function encodeCursor(position: readonly [string, string]): string {
  return Buffer.from(JSON.stringify(position)).toString('base64url');
}

/** @returns `null` si el texto no es un par de textos codificado así. */
export function decodeCursor(cursor: string): [string, string] | null {
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
  if (!Array.isArray(value) || value.length !== 2) return null;
  const [key, id] = value as unknown[];
  return typeof key === 'string' && typeof id === 'string' ? [key, id] : null;
}

/**
 * La posición de la que sigue una página, o `null` en la primera. Falla con 400
 * `VALIDATION_FAILED` si `decode` no reconoce el cursor.
 */
export function cursorPosition<P>(
  cursor: string | undefined,
  decode: (cursor: string) => P | null,
): Effect.Effect<P | null, ApiError> {
  if (cursor === undefined) return Effect.succeed(null);
  const position = decode(cursor);
  if (!position) {
    return Effect.fail(
      apiError(400, 'VALIDATION_FAILED', 'Revisa los datos enviados.', {
        fields: [{ path: 'cursor', message: 'No es un cursor válido.' }],
      }),
    );
  }
  return Effect.succeed(position);
}
