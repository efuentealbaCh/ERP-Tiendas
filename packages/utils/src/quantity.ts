import { UNIT_BASE_FACTOR, type ProductUnit } from '@app/types';

/** Sufijo que acompaña a una cantidad al mostrarla. */
const UNIT_SUFFIX: Record<ProductUnit, string> = {
  unit: '',
  kg: ' kg',
  l: ' l',
};

/**
 * Lee una cantidad digitada en la unidad de venta y la devuelve en la unidad
 * base, entera: `'1,5'` kg → 1500 (gramos). `unit` admite solo enteros; `kg` y
 * `l`, hasta 3 decimales con coma. No admite el punto: en Chile también separa
 * miles.
 *
 * @returns `null` si no es una cantidad válida para esa unidad.
 */
export function parseQuantity(input: string, unit: ProductUnit): number | null {
  const value = input.trim();
  const match =
    unit === 'unit'
      ? /^(\d+)$/.exec(value)
      : /^(\d+)(?:,(\d{1,3}))?$/.exec(value);
  if (!match) return null;
  const factor = UNIT_BASE_FACTOR[unit];
  const decimals = (match[2] ?? '').padEnd(3, '0');
  const quantity =
    Number(match[1]) * factor + (unit === 'unit' ? 0 : Number(decimals));
  return Number.isSafeInteger(quantity) ? quantity : null;
}

/**
 * Una cantidad en unidad base como texto para un campo de formulario, en la
 * unidad de venta y sin sufijo: 1500 g → `'1,5'`. `parseQuantity` la vuelve a
 * leer igual.
 */
export function quantityInputValue(
  quantity: number,
  unit: ProductUnit,
): string {
  if (!Number.isSafeInteger(quantity)) {
    throw new RangeError('La cantidad debe ser un entero');
  }
  if (unit === 'unit') return String(quantity);
  const sign = quantity < 0 ? '-' : '';
  const magnitude = Math.abs(quantity);
  const whole = Math.floor(magnitude / UNIT_BASE_FACTOR[unit]);
  const fraction = String(magnitude % UNIT_BASE_FACTOR[unit])
    .padStart(3, '0')
    .replace(/0+$/, '');
  return `${sign}${whole}${fraction ? `,${fraction}` : ''}`;
}

/** Para mostrar: 1500, `'kg'` → `'1,5 kg'`; 3, `'unit'` → `'3'`. */
export function formatQuantity(quantity: number, unit: ProductUnit): string {
  return `${quantityInputValue(quantity, unit)}${UNIT_SUFFIX[unit]}`;
}
