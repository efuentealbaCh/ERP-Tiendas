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
