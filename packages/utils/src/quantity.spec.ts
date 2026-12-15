import { describe, expect, it } from 'bun:test';
import type { ProductUnit } from '@app/types';
import {
  formatQuantity,
  parseQuantity,
  quantityInputValue,
} from './quantity.js';

describe('parseQuantity', () => {
  it.each([
    ['1,5', 'kg', 1500],
    ['1,2', 'l', 1200],
    ['0,125', 'kg', 125],
    ['2', 'kg', 2000],
    [' 3 ', 'unit', 3],
    ['0', 'unit', 0],
    ['0,001', 'l', 1],
  ] as const)('%p %s → %i', (input, unit, quantity) => {
    expect(parseQuantity(input, unit)).toBe(quantity);
  });

  it.each([
    ['1,2345', 'kg'],
    ['2,5', 'unit'],
    ['-1', 'unit'],
    ['-1,5', 'kg'],
    ['', 'kg'],
    ['1.5', 'kg'],
    ['1,', 'kg'],
    [',5', 'kg'],
    ['abc', 'unit'],
    ['99999999999999999', 'kg'],
  ] as const)('rechaza %p en %s', (input, unit) => {
    expect(parseQuantity(input, unit)).toBeNull();
  });
});

describe('formatQuantity', () => {
  it.each([
    [1500, 'kg', '1,5 kg'],
    [1000, 'l', '1 l'],
    [125, 'kg', '0,125 kg'],
    [3, 'unit', '3'],
    [-250, 'kg', '-0,25 kg'],
  ] as const)('%i %s → %p', (quantity, unit, text) => {
    expect(formatQuantity(quantity, unit)).toBe(text);
  });

  it('falla con una cantidad que no es entera', () => {
    expect(() => formatQuantity(1.5, 'unit')).toThrow(RangeError);
  });
});

describe('quantityInputValue', () => {
  it.each<[number, ProductUnit]>([
    [0, 'unit'],
    [42, 'unit'],
    [1, 'kg'],
    [1500, 'kg'],
    [2010, 'l'],
    [123456, 'l'],
  ])('ida y vuelta de %i %s', (quantity, unit) => {
    expect(parseQuantity(quantityInputValue(quantity, unit), unit)).toBe(
      quantity,
    );
  });
});
