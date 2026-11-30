import { cleanLine } from './text.js';

/**
 * Cuerpo sin puntos o con puntos de miles bien puestos, guion opcional (puede
 * llevar un espacio a cada lado) y dígito verificador.
 */
const RUT = /^(\d{1,3}(?:\.\d{3})+|\d+)(?: ?- ?)?([\dkK])$/;

const MAX_BODY_DIGITS = 8;

/** Dígito verificador por módulo 11, con factores 2 a 7 de derecha a izquierda. */
function checkDigit(body: string): string {
  let sum = 0;
  let factor = 2;
  for (const digit of [...body].reverse()) {
    sum += Number(digit) * factor;
    factor = factor === 7 ? 2 : factor + 1;
  }
  const result = 11 - (sum % 11);
  if (result === 11) return '0';
  return result === 10 ? 'K' : String(result);
}

/**
 * Valida un RUT y lo deja como se guarda: `12345678-5`, sin puntos ni ceros a
 * la izquierda y con la K en mayúscula. El cuerpo va de 1 a 99.999.999.
 *
 * @returns el RUT normalizado, o `null` si no es válido (la api responde
 *   `INVALID_RUT`). No lanza errores.
 */
export function normalizeRut(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const match = RUT.exec(cleanLine(input));
  if (!match) return null;
  // Los dos grupos son obligatorios: si hubo coincidencia, existen.
  const [, written, digit] = match as unknown as [string, string, string];
  const body = written.replaceAll('.', '').replace(/^0+/, '');
  if (body === '' || body.length > MAX_BODY_DIGITS) return null;
  const expected = checkDigit(body);
  return digit.toUpperCase() === expected ? `${body}-${expected}` : null;
}

/**
 * Muestra un RUT como `12.345.678-5`.
 *
 * @param rut RUT válido, normalmente el guardado.
 * @throws RangeError si no es válido. Lo que escribe una persona se valida
 *   antes con `normalizeRut`.
 */
export function formatRut(rut: string): string {
  const normalized = normalizeRut(rut);
  if (normalized === null) {
    // Sin el valor en el mensaje: es un dato personal y puede acabar en un log.
    throw new RangeError('El RUT no es válido');
  }
  return normalized.replace(/\B(?=(\d{3})+-)/g, '.');
}
