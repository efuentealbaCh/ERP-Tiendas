function assertInteger(amount: number): void {
  if (!Number.isSafeInteger(amount)) {
    throw new RangeError('El monto debe ser un entero en CLP');
  }
}

/** Formatea un monto entero en CLP, por ejemplo `$12.990`. */
export function formatClp(amount: number): string {
  assertInteger(amount);
  const digits = String(Math.abs(amount)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${amount < 0 ? '-' : ''}$${digits}`;
}

/**
 * Redondeo del efectivo (Ley 20.956): a la decena más cercana, bajando de
 * 1 a 5 y subiendo de 6 a 9. Solo se aplica a montos pagados en efectivo.
 *
 * @param amount monto a pagar, entero y no negativo.
 */
export function roundCashTotal(amount: number): number {
  assertInteger(amount);
  if (amount < 0) {
    throw new RangeError('El monto a redondear no puede ser negativo');
  }
  const remainder = amount % 10;
  return remainder <= 5 ? amount - remainder : amount + (10 - remainder);
}
