import { describe, expect, it } from 'bun:test';
import { effectivePrice } from './price.js';

describe('effectivePrice', () => {
  it('usa el precio del local si existe', () => {
    expect(effectivePrice(1000, 900)).toBe(900);
    expect(effectivePrice(1000, 0)).toBe(0);
  });

  it('sin precio del local, rige el del catálogo', () => {
    expect(effectivePrice(1000, null)).toBe(1000);
    expect(effectivePrice(1000, undefined)).toBe(1000);
  });

  it('un servicio a cotizar sigue sin precio, salvo en un local con precio', () => {
    expect(effectivePrice(null, undefined)).toBeNull();
    expect(effectivePrice(null, 15000)).toBe(15000);
  });
});
