import {
  PIN_MAX_LENGTH,
  PIN_MIN_LENGTH,
  type WeakPinDetails,
} from '@app/types';

/** Solo dígitos ASCII, entre el largo mínimo y el máximo. */
const FORMAT = new RegExp(`^[0-9]{${PIN_MIN_LENGTH},${PIN_MAX_LENGTH}}$`);

/** Cuánto sube (módulo 10) cada dígito: igual, uno más o uno menos. */
const TRIVIAL_STEPS = [0, 1, 9];

/** Cada dígito avanza lo mismo que el anterior. Después del 9 sigue el 0. */
function advancesBy(pin: string, step: number): boolean {
  return [...pin]
    .slice(1)
    .every((digit, i) => (Number(digit) - Number(pin[i]) + 10) % 10 === step);
}

/**
 * Comprueba un PIN nuevo (decisión D6): de 4 a 6 dígitos, sin que todos se
 * repitan (`1111`) ni vayan seguidos (`1234`, `4321`, `7890`).
 *
 * @returns Por qué se rechaza, o `null` si sirve.
 */
export function checkPin(pin: string): WeakPinDetails['reason'] | null {
  if (!FORMAT.test(pin)) return 'format';
  return TRIVIAL_STEPS.some((step) => advancesBy(pin, step)) ? 'trivial' : null;
}
