import { TAX_RATES, type TaxRate } from '@app/types';

/** Un monto con IVA incluido, separado en neto e impuesto. */
export interface TaxSplit {
  /** Con IVA. */
  readonly gross: number;
  readonly net: number;
  /** `gross - net`. */
  readonly tax: number;
}

function assertAmount(amount: number): void {
  if (!Number.isSafeInteger(amount)) {
    throw new RangeError('El monto debe ser un entero en CLP');
  }
}

/** División entera redondeando la mitad lejos del cero. */
function roundedDivision(numerator: bigint, denominator: bigint): bigint {
  const negative = numerator < 0n;
  const magnitude = negative ? -numerator : numerator;
  let quotient = magnitude / denominator;
  if ((magnitude % denominator) * 2n >= denominator) quotient += 1n;
  return negative ? -quotient : quotient;
}

/**
 * Separa neto e impuesto de un monto con IVA incluido, en enteros:
 * net = round(gross × 100 / (100 + taxRate)), la mitad lejos del cero (puede
 * ser negativo, en devoluciones); tax = gross − net. Se aplica una vez por
 * documento y tasa, nunca por unidad.
 *
 * @throws {RangeError} Si `gross` no es un entero seguro.
 */
export function splitTax(gross: number, taxRate: TaxRate): TaxSplit {
  assertAmount(gross);
  const net = Number(
    roundedDivision(BigInt(gross) * 100n, BigInt(100 + taxRate)),
  );
  return { gross, net, tax: gross - net };
}

/** Impuestos de un documento. */
export interface DocumentTax {
  readonly gross: number;
  readonly net: number;
  readonly tax: number;
  /** Lo exento (tasa 0), que también está en `gross` y `net`. */
  readonly exempt: number;
  /** Una entrada por tasa presente, en el orden de `TAX_RATES`. */
  readonly byRate: readonly (TaxSplit & { readonly taxRate: TaxRate })[];
}

/**
 * Suma las líneas por tasa y separa una sola vez por tasa: el neto del
 * documento puede diferir de la suma de los netos de cada línea.
 *
 * @throws {RangeError} Si algún monto no es un entero seguro.
 */
export function splitDocumentTax(
  lines: readonly { readonly amount: number; readonly taxRate: TaxRate }[],
): DocumentTax {
  const totals = new Map<TaxRate, number>();
  for (const { amount, taxRate } of lines) {
    assertAmount(amount);
    const total = (totals.get(taxRate) ?? 0) + amount;
    assertAmount(total);
    totals.set(taxRate, total);
  }
  const byRate = TAX_RATES.filter((rate) => totals.has(rate)).map(
    (taxRate) => ({ ...splitTax(totals.get(taxRate)!, taxRate), taxRate }),
  );
  const sum = (pick: (split: TaxSplit) => number) =>
    byRate.reduce((total, split) => total + pick(split), 0);
  return {
    gross: sum((split) => split.gross),
    net: sum((split) => split.net),
    tax: sum((split) => split.tax),
    exempt: totals.get(0) ?? 0,
    byRate,
  };
}
