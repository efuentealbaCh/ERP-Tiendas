import { describe, expect, it } from 'bun:test';
import { formatClp, roundCashTotal } from './money.js';

describe('formatClp', () => {
  it.each([
    [0, '$0'],
    [990, '$990'],
    [12990, '$12.990'],
    [1234567, '$1.234.567'],
    [-1500, '-$1.500'],
  ])('formatea %i como %s', (amount, expected) => {
    expect(formatClp(amount)).toBe(expected);
  });

  it('rechaza decimales', () => {
    expect(() => formatClp(10.5)).toThrow(RangeError);
  });
});

describe('roundCashTotal', () => {
  it.each([
    [0, 0],
    [1000, 1000],
    [1001, 1000],
    [1005, 1000],
    [1006, 1010],
    [1009, 1010],
    [4, 0],
    [6, 10],
  ])('redondea %i a %i', (amount, expected) => {
    expect(roundCashTotal(amount)).toBe(expected);
  });

  it.each([-10, 100.5, Number.NaN])('rechaza %p', (amount) => {
    expect(() => roundCashTotal(amount)).toThrow(RangeError);
  });
});
