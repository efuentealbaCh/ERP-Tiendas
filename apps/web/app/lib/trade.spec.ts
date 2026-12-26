import { describe, expect, it } from 'vitest';
import {
  axisTicks,
  describeChange,
  describeSold,
  formatBucket,
  formatCompactClp,
  parseTradeDays,
  parseTradeSort,
  sortBuckets,
} from './trade';

describe('describeChange', () => {
  it.each([
    [120, 100, { trend: 'up', percent: '20 %' }],
    [75, 100, { trend: 'down', percent: '25 %' }],
    [1500, 100, { trend: 'up', percent: '1.400 %' }],
    [1001, 1000, { trend: 'same', percent: '0 %' }],
    [100, 0, null],
  ])('%i frente a %i', (total, previous, change) => {
    expect(describeChange(total, previous)).toEqual(change);
  });
});

describe('sortBuckets', () => {
  const day = (to: string, sales: number, previousSales: number) => ({
    from: to,
    to,
    sales,
    salesCount: 1,
    previousSales,
    purchases: 0,
    purchasesCount: 0,
  });
  const days = [
    day('2026-12-21', 300, 0),
    day('2026-12-22', 100, 200),
    day('2026-12-23', 200, 100),
  ];
  const order = (...args: [Parameters<typeof sortBuckets>[1], boolean]) =>
    sortBuckets(days, ...args).map(({ to }) => to.slice(-2));

  it('ordena por fecha o por monto, en los dos sentidos', () => {
    expect(order('fecha', false)).toEqual(['23', '22', '21']);
    expect(order('ventas', false)).toEqual(['21', '23', '22']);
    expect(order('ventas', true)).toEqual(['22', '23', '21']);
  });

  it('deja al final lo que no se puede comparar', () => {
    expect(order('cambio', false)).toEqual(['23', '22', '21']);
    expect(order('cambio', true)).toEqual(['22', '23', '21']);
  });
});

describe('lo que llega en la dirección', () => {
  it('acepta solo sus períodos y no repite el habitual', () => {
    expect([7, 28, 91, 8, '7', undefined].map(parseTradeDays)).toEqual([
      7,
      undefined,
      91,
      undefined,
      undefined,
      undefined,
    ]);
  });

  it('acepta solo sus columnas', () => {
    expect(parseTradeSort('ventas')).toBe('ventas');
    expect(parseTradeSort('toString')).toBeUndefined();
  });
});

describe('axisTicks', () => {
  it.each([
    [0, [0, 1]],
    [100, [0, 50, 100]],
    [730_000, [0, 200_000, 400_000, 600_000, 800_000]],
    [1_050_000, [0, 500_000, 1_000_000, 1_500_000]],
  ])('cubre %i con pasos redondos', (max, ticks) => {
    expect(axisTicks(max)).toEqual(ticks);
  });
});

describe('textos', () => {
  it('abrevia los montos del eje', () => {
    expect([0, 5000, 500_000, 1_500_000].map(formatCompactClp)).toEqual([
      '$0',
      '$5.000',
      '$500 mil',
      '$1,5 M',
    ]);
  });

  it('escribe el día sin moverlo de zona', () => {
    expect(formatBucket({ from: '2026-12-23', to: '2026-12-23' })).toBe(
      'mié, 23 dic',
    );
    expect(formatBucket({ from: '2026-12-17', to: '2026-12-23' })).toBe(
      '17 dic al 23 dic',
    );
  });

  it('cuenta en la unidad de venta', () => {
    expect(describeSold({ quantity: 1312, unit: 'unit' })).toBe(
      '1.312 unidades',
    );
    expect(describeSold({ quantity: 84_500, unit: 'kg' })).toBe('84,5 kg');
    expect(describeSold({ quantity: 1_123_800, unit: 'kg' })).toBe(
      '1.123,8 kg',
    );
    expect(describeSold({ quantity: 1, unit: null })).toBe('1 vez');
  });
});
