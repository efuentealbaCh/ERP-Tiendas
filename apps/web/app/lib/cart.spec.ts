import { describe, expect, it } from 'vitest';
import {
  addToCart,
  cartTotals,
  cashSuggestions,
  changeLine,
  readEntry,
  type SaleItem,
} from './cart';

const item = (change: Partial<SaleItem> = {}): SaleItem => ({
  id: 'pan',
  name: 'Pan',
  kind: 'product',
  unit: 'unit',
  price: 1193,
  photo: null,
  categoryId: null,
  ...change,
});
const cheese = item({ id: 'queso', unit: 'kg', price: 9990 });

describe('la cuenta de la caja', () => {
  it('junta el mismo producto en una línea y suma lo pesado por kilo', () => {
    const lines = addToCart(
      addToCart(addToCart([], item()), item()),
      cheese,
      250,
    );
    expect(lines.map((line) => line.quantity)).toEqual([2, 250]);
    expect(cartTotals(lines, 'debit').total).toBe(2386 + 2498);
  });

  it('redondea solo si se paga en efectivo', () => {
    const lines = addToCart([], item());
    expect(cartTotals(lines, 'cash')).toMatchObject({
      total: 1190,
      rounding: -3,
    });
    expect(cartTotals(lines, 'debit')).toMatchObject({
      total: 1193,
      rounding: 0,
    });
  });

  it('el descuento no deja una línea en negativo', () => {
    const lines = changeLine(addToCart([], item()), 'pan', { discount: 5000 });
    expect(cartTotals(lines, 'debit')).toMatchObject({
      discount: 1193,
      total: 0,
    });
  });

  it('una cantidad en cero quita la línea', () => {
    expect(changeLine(addToCart([], item()), 'pan', { quantity: 0 })).toEqual(
      [],
    );
  });

  it.each([
    ['3*7801234567894', { times: 3, code: '7801234567894' }],
    ['7801234567894', { times: 1, code: '7801234567894' }],
    ['12 x leche', { times: 12, code: 'leche' }],
    ['0*pan', { times: 1, code: '0*pan' }],
  ])('lee «%s»', (text, entry) => {
    expect(readEntry(text)).toEqual(entry);
  });

  it('sugiere el justo y los billetes que lo cubren', () => {
    expect(cashSuggestions(4870)).toEqual([4870, 5000, 10_000, 20_000]);
    expect(cashSuggestions(5000)).toEqual([5000, 10_000, 20_000]);
    expect(cashSuggestions(0)).toEqual([]);
  });
});
