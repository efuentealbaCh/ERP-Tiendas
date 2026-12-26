import { UNIT_BASE_FACTOR, type ProductUnit } from '@app/types';

/**
 * Precio que rige en un local: el propio del local o, si no hay, el del
 * catálogo. Un servicio «a cotizar» (`null`) con precio en un local queda con
 * precio en ese local.
 */
export function effectivePrice(
  catalogPrice: number | null,
  storePrice: number | null | undefined,
): number | null {
  return storePrice ?? catalogPrice;
}

/**
 * Importe de una línea, con IVA: el precio es por unidad de venta y la cantidad
 * viene en unidad base (gramos o mililitros en lo que se pesa). Se redondea una
 * sola vez, al peso.
 */
export function lineAmount(
  unitPrice: number,
  quantity: number,
  unit: ProductUnit,
): number {
  return Math.round((unitPrice * quantity) / UNIT_BASE_FACTOR[unit]);
}
