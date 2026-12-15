import type { ApiErrorCode } from '@app/types';
import { describe, expect, it } from 'vitest';
import { ApiError } from './api';
import { barcodeProblems, catalogAccess, readCodeEntry } from './catalog';

const ALL = [] as const;
const device = 'store-device';
const cashier = (storeIds: readonly string[]) => ({
  storeId: device,
  storeIds: [...storeIds],
});

describe('catalogAccess: con la cuenta', () => {
  it('el dueño y el administrador con todos los locales gestionan el catálogo', () => {
    expect(
      catalogAccess({ roles: ['owner'], storeIds: ALL, cashier: null })
        .canManage,
    ).toBe(true);
    expect(
      catalogAccess({ roles: ['manager'], storeIds: ALL, cashier: null })
        .canManage,
    ).toBe(true);
  });

  it('un administrador limitado no gestiona, pero fija precios de sus locales', () => {
    const access = catalogAccess({
      roles: ['manager'],
      storeIds: ['a'],
      cashier: null,
    });
    expect(access.canManage).toBe(false);
    expect(access.canSetStorePrice('a')).toBe(true);
    expect(access.canSetStorePrice('b')).toBe(false);
  });

  it('el dueño fija el precio de cualquier local', () => {
    const access = catalogAccess({
      roles: ['owner'],
      storeIds: ALL,
      cashier: null,
    });
    expect(access.canSetStorePrice('cualquiera')).toBe(true);
  });

  it.each(['cashier', 'reception', 'professional', 'stock'] as const)(
    'el rol %s no cambia nada',
    (role) => {
      const access = catalogAccess({
        roles: [role],
        storeIds: ALL,
        cashier: null,
      });
      expect(access.canManage).toBe(false);
      expect(access.canSetStorePrice('a')).toBe(false);
    },
  );

  it('solo ven el costo los roles que lo reciben', () => {
    const cost = (role: 'owner' | 'manager' | 'stock' | 'cashier') =>
      catalogAccess({ roles: [role], storeIds: ALL, cashier: null })
        .canViewCost;
    expect(cost('stock')).toBe(true);
    expect(cost('manager')).toBe(true);
    expect(cost('cashier')).toBe(false);
  });
});

describe('catalogAccess: con un cajero activo (D4)', () => {
  it('un dueño con su PIN gestiona el catálogo general aunque el equipo sea de un local', () => {
    const access = catalogAccess({
      roles: ['owner'],
      storeIds: [device],
      cashier: cashier(ALL),
    });
    expect(access.canManage).toBe(true);
  });

  it('un administrador limitado con su PIN no lo gestiona', () => {
    const access = catalogAccess({
      roles: ['manager'],
      storeIds: [device],
      cashier: cashier([device, 'otro']),
    });
    expect(access.canManage).toBe(false);
  });

  it('el precio por local solo se fija en el local del dispositivo', () => {
    const access = catalogAccess({
      roles: ['owner'],
      storeIds: [device],
      cashier: cashier(ALL),
    });
    expect(access.canSetStorePrice(device)).toBe(true);
    expect(access.canSetStorePrice('otro')).toBe(false);
  });

  it('un cajero con su PIN no cambia nada', () => {
    const access = catalogAccess({
      roles: ['cashier'],
      storeIds: [device],
      cashier: cashier([device]),
    });
    expect(access.canManage).toBe(false);
    expect(access.canSetStorePrice(device)).toBe(false);
  });
});

const failure = (code: ApiErrorCode, details?: unknown) =>
  new ApiError(409, code, 'msg', details);

describe('barcodeProblems', () => {
  it('BARCODE_TAKEN señala el código por su posición y enlaza al dueño', () => {
    const problems = barcodeProblems(
      failure('BARCODE_TAKEN', { barcode: '7801234567894', index: 2, itemId: 'p9' }),
    );
    expect(problems).toEqual([
      { index: 2, message: 'Otro producto ya usa este código.', itemId: 'p9' },
    ]);
  });

  it('una validación fallida reparte barcodes.<índice> y deja el resto', () => {
    const problems = barcodeProblems(
      failure('VALIDATION_FAILED', {
        fields: [
          { path: 'name', message: 'Es obligatorio.' },
          { path: 'barcodes.1', message: 'No es un código válido.' },
          { path: 'barcodes', message: 'Usa como máximo 10 códigos.' },
        ],
      }),
    );
    expect(problems).toEqual([{ index: 1, message: 'No es un código válido.' }]);
  });

  it('otros errores no dicen nada de los códigos', () => {
    expect(barcodeProblems(failure('ITEM_CHANGED'))).toEqual([]);
    expect(barcodeProblems(new Error('x'))).toEqual([]);
  });
});

describe('readCodeEntry', () => {
  it('normaliza lo que digita la persona o teclea el lector', () => {
    expect(readCodeEntry(' 7801234567894\n', [])).toEqual({
      ok: true,
      code: '7801234567894',
    });
    expect(readCodeEntry('7 8012 3456\t7894', [])).toMatchObject({
      ok: true,
      code: '7801234567894',
    });
  });

  it('un UPC-A entra como EAN-13', () => {
    expect(readCodeEntry('036000291452', [])).toEqual({
      ok: true,
      code: '0036000291452',
    });
  });

  it('rechaza lo vacío, lo inválido y lo repetido (también en otra forma)', () => {
    expect(readCodeEntry('  ', [])).toMatchObject({ ok: false });
    expect(readCodeEntry('7801234567890', [])).toMatchObject({
      ok: false,
      message: expect.stringContaining('No es un código de barras válido'),
    });
    expect(readCodeEntry('036000291452', ['0036000291452'])).toEqual({
      ok: false,
      message: 'Este código ya está en la lista.',
    });
  });

  it('no pasa del máximo de códigos por producto', () => {
    const full = Array.from({ length: 10 }, (_, index) => `x${index}`);
    expect(readCodeEntry('7801234567894', full)).toEqual({
      ok: false,
      message: 'Usa como máximo 10 códigos.',
    });
  });
});
