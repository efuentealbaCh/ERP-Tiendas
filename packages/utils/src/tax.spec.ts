import { describe, expect, it } from 'bun:test';
import { splitDocumentTax, splitTax } from './tax.js';

describe('splitTax', () => {
  it.each([
    [1190, 19, 1000, 190],
    [1000, 19, 840, 160],
    [1, 19, 1, 0],
    [0, 19, 0, 0],
    [-1190, 19, -1000, -190],
    [-1000, 19, -840, -160],
    [990, 0, 990, 0],
  ] as const)('%i con %i %% → neto %i e IVA %i', (gross, rate, net, tax) => {
    expect(splitTax(gross, rate)).toEqual({ gross, net, tax });
  });

  it('redondea igual hacia arriba y hacia abajo en negativos', () => {
    // 71 × 100 / 119 = 59,66 y 70 × 100 / 119 = 58,82.
    expect(splitTax(71, 19).net).toBe(60);
    expect(splitTax(-71, 19).net).toBe(-60);
    expect(splitTax(70, 19).net).toBe(59);
    expect(splitTax(-70, 19).net).toBe(-59);
  });

  it.each([1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1])(
    'falla con %p',
    (gross) => {
      expect(() => splitTax(gross, 19)).toThrow(RangeError);
    },
  );
});

describe('splitDocumentTax', () => {
  it('separa una sola vez por tasa, no por línea', () => {
    const lines = [
      { amount: 1000, taxRate: 19 as const },
      { amount: 1000, taxRate: 19 as const },
      { amount: 1000, taxRate: 19 as const },
    ];
    const byLine = lines.reduce(
      (total, line) => total + splitTax(line.amount, line.taxRate).net,
      0,
    );

    const document = splitDocumentTax(lines);

    expect(byLine).toBe(2520);
    expect(document.net).toBe(2521);
    expect(document).toMatchObject({ gross: 3000, tax: 479, exempt: 0 });
  });

  it('suma lo exento aparte y entrega cada tasa', () => {
    const document = splitDocumentTax([
      { amount: 500, taxRate: 0 },
      { amount: 1190, taxRate: 19 },
      { amount: 300, taxRate: 0 },
    ]);

    expect(document).toEqual({
      gross: 1990,
      net: 1800,
      tax: 190,
      exempt: 800,
      byRate: [
        { gross: 1190, net: 1000, tax: 190, taxRate: 19 },
        { gross: 800, net: 800, tax: 0, taxRate: 0 },
      ],
    });
  });

  it('un documento vacío es cero', () => {
    expect(splitDocumentTax([])).toEqual({
      gross: 0,
      net: 0,
      tax: 0,
      exempt: 0,
      byRate: [],
    });
  });

  it('falla con un monto que no es entero o una suma que se desborda', () => {
    expect(() => splitDocumentTax([{ amount: 0.5, taxRate: 19 }])).toThrow(
      RangeError,
    );
    expect(() =>
      splitDocumentTax([
        { amount: Number.MAX_SAFE_INTEGER, taxRate: 19 },
        { amount: 1, taxRate: 19 },
      ]),
    ).toThrow(RangeError);
  });
});
