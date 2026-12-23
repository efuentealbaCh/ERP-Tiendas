import { describe, expect, it } from 'vitest';
import {
  axisTicks,
  describeChange,
  describeSold,
  formatBucket,
  formatCompactClp,
} from './trade';

describe('describeChange', () => {
  it.each([
    [120, 100, 'up', '20 % más que los 7 días anteriores'],
    [75, 100, 'down', '25 % menos que los 7 días anteriores'],
    [100, 100, 'same', 'Igual que los 7 días anteriores'],
    [100, 0, 'same', 'Sin datos de los 7 días anteriores'],
  ])('%i frente a %i', (total, previousTotal, trend, text) => {
    expect(
      describeChange({ total, previousTotal }, 'los 7 días anteriores'),
    ).toEqual({
      trend,
      text,
    });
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
