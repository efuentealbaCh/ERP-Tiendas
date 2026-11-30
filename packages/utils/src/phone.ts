import { cleanLine } from './text.js';

/** Signos que se usan al escribir un teléfono y no cambian el número. */
const SEPARATORS = /[ ().-]/g;

/**
 * Número chileno: nueve dígitos (móvil, o fijo con su código de área), con el
 * prefijo `+56` o `56` opcional. Ninguno empieza en 0 ni en 1. No se comprueba
 * que el código de área exista.
 */
const CHILEAN_PHONE = /^(?:\+?56)?([2-9]\d{8})$/;

/**
 * Valida un teléfono chileno y lo deja como se guarda: `+56912345678`. Los
 * números extranjeros no se aceptan.
 *
 * @returns el teléfono normalizado, o `null` si no es válido (la api responde
 *   `INVALID_PHONE`). No lanza errores.
 */
export function normalizePhone(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const match = CHILEAN_PHONE.exec(cleanLine(input).replace(SEPARATORS, ''));
  return match ? `+56${match[1]}` : null;
}

/**
 * Muestra un teléfono: `+56 9 1234 5678` para móviles y Santiago (empiezan en 9
 * y 2) y `+56 32 234 5678` para los demás, con código de área de dos dígitos.
 *
 * @param phone teléfono válido, normalmente el guardado.
 * @throws RangeError si no es válido. Lo que escribe una persona se valida
 *   antes con `normalizePhone`.
 */
export function formatPhone(phone: string): string {
  const normalized = normalizePhone(phone);
  if (normalized === null) {
    // Sin el valor en el mensaje: es un dato personal y puede acabar en un log.
    throw new RangeError('El teléfono no es válido');
  }
  const national = normalized.slice('+56'.length);
  const [areaEnd, middleEnd] = /^[29]/.test(national) ? [1, 5] : [2, 5];
  return [
    '+56',
    national.slice(0, areaEnd),
    national.slice(areaEnd, middleEnd),
    national.slice(middleEnd),
  ].join(' ');
}
