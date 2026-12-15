/**
 * Códigos de barras GS1 del catálogo (D14): EAN-8, EAN-13, UPC-A y UPC-E. Un
 * UPC-A se guarda como EAN-13 (con un 0 adelante) y un UPC-E se expande a su
 * UPC-A, así la restricción única del negocio compara la misma forma (R11).
 */

const DIGITS = /^\d+$/;

/** Dígito verificador GS1 (módulo 10) de los dígitos sin verificador. */
function checkDigit(body: string): number {
  let sum = 0;
  for (let index = 0; index < body.length; index += 1) {
    // Desde la derecha, el primer dígito pesa 3, el siguiente 1, y así.
    const fromRight = body.length - 1 - index;
    sum += Number(body[index]) * (fromRight % 2 === 0 ? 3 : 1);
  }
  return (10 - (sum % 10)) % 10;
}

function hasValidCheck(code: string): boolean {
  return checkDigit(code.slice(0, -1)) === Number(code.at(-1));
}

/**
 * El UPC-A de un UPC-E de 8 dígitos (sistema 0 o 1, seis de datos y el
 * verificador), o `null` si no es un UPC-E válido.
 */
export function expandUpcE(code: string): string | null {
  if (code.length !== 8 || !DIGITS.test(code)) return null;
  const system = code[0]!;
  if (system !== '0' && system !== '1') return null;
  const [d1, d2, d3, d4, d5, d6] = code.slice(1, 7);
  let body: string;
  switch (d6) {
    case '0':
    case '1':
    case '2':
      body = `${d1}${d2}${d6}0000${d3}${d4}${d5}`;
      break;
    case '3':
      body = `${d1}${d2}${d3}00000${d4}${d5}`;
      break;
    case '4':
      body = `${d1}${d2}${d3}${d4}00000${d5}`;
      break;
    default:
      body = `${d1}${d2}${d3}${d4}${d5}0000${d6}`;
  }
  const upcA = `${system}${body}${code[7]}`;
  return hasValidCheck(upcA) ? upcA : null;
}

/**
 * Forma en que se guarda y se compara un código: solo dígitos, sin espacios en
 * los bordes. EAN-8 y EAN-13 quedan igual; un UPC-A pasa a EAN-13; un código de
 * 8 dígitos que no es un EAN-8 válido se prueba como UPC-E y se expande. Si es
 * válido de ambas formas, se guarda como EAN-8 (ver `barcodeCandidates`).
 *
 * @returns `null` si no es un código válido (también los códigos internos).
 */
export function normalizeBarcode(code: string): string | null {
  const value = code.trim();
  if (!DIGITS.test(value)) return null;
  switch (value.length) {
    case 8: {
      if (hasValidCheck(value)) return value;
      const upcA = expandUpcE(value);
      return upcA ? `0${upcA}` : null;
    }
    case 12:
      return hasValidCheck(value) ? `0${value}` : null;
    case 13:
      return hasValidCheck(value) ? value : null;
    default:
      return null;
  }
}

/** EAN-8, EAN-13, UPC-A o UPC-E con su dígito verificador. */
export function isValidBarcode(code: string): boolean {
  return normalizeBarcode(code) !== null;
}

/**
 * Las formas guardadas que puede tener un código leído, en el orden en que se
 * buscan: primero tal cual y, si además es un UPC-E válido, su expansión. Un
 * código de 8 dígitos puede ser EAN-8 y UPC-E a la vez.
 */
export function barcodeCandidates(code: string): string[] {
  const normalized = normalizeBarcode(code);
  if (!normalized) return [];
  if (normalized.length !== 8) return [normalized];
  const upcA = expandUpcE(normalized);
  return upcA ? [normalized, `0${upcA}`] : [normalized];
}
