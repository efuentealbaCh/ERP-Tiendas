import { describe, expect, it } from 'bun:test';
import {
  auditQuerySchema,
  barcodeListSchema,
  catalogItemQuerySchema,
  catalogLookupQuerySchema,
  createCatalogItemRequestSchema,
  createCategoryRequestSchema,
  setStorePriceRequestSchema,
  skuSchema,
  updateProductRequestSchema,
  updateServiceRequestSchema,
  createBusinessRequestSchema,
  createInvitationRequestSchema,
  createStoreRequestSchema,
  isCalendarDay,
  loginRequestSchema,
  parseEmail,
  updateBusinessRequestSchema,
} from './schemas.js';

describe('shared zod schemas', () => {
  it('normaliza y valida correos de envio', () => {
    expect(parseEmail('  Ana@Ejemplo.CL ')).toBe('ana@ejemplo.cl');
    expect(parseEmail('sin-arroba')).toBeNull();
    expect(parseEmail(`${'a'.repeat(250)}@b.cl`)).toBeNull();
  });

  it('rechaza campos no declarados en los esquemas estrictos', () => {
    const result = loginRequestSchema.safeParse({
      email: 'ana@ejemplo.cl',
      password: 'secret',
      extra: true,
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.code).toBe('unrecognized_keys');
  });

  it('limpia nombres y conserva null para borrar campos opcionales', () => {
    expect(
      createBusinessRequestSchema.parse({
        name: '  Almacén   Central ',
        rut: null,
        ownerEmail: '  ADMIN@Negocio.CL ',
      }),
    ).toEqual({
      name: 'Almacén Central',
      rut: null,
      ownerEmail: 'admin@negocio.cl',
    });

    expect(
      updateBusinessRequestSchema.parse({
        rut: null,
        revision: 2,
      }),
    ).toEqual({
      rut: null,
      revision: 2,
    });

    expect(
      createStoreRequestSchema.parse({
        name: '  Sucursal  1 ',
        address: '  Av.   Principal 123  ',
      }),
    ).toEqual({
      name: 'Sucursal 1',
      address: 'Av. Principal 123',
    });
  });

  it('valida fechas calendario reales y limites de paginacion en consulta', () => {
    expect(isCalendarDay('2026-02-28')).toBe(true);
    expect(isCalendarDay('2026-02-29')).toBe(false);
    expect(isCalendarDay('2024-02-29')).toBe(true);

    expect(
      auditQuerySchema.parse({
        limit: '25',
        from: '2026-12-01',
        to: '2026-12-13',
      }),
    ).toEqual({
      limit: 25,
      from: '2026-12-01',
      to: '2026-12-13',
    });

    expect(auditQuerySchema.safeParse({ from: '2026-02-30' }).success).toBe(
      false,
    );
  });

  it('valida roles y UUIDs en invitaciones', () => {
    const valid = createInvitationRequestSchema.safeParse({
      email: 'cajero@ejemplo.cl',
      roles: ['cashier'],
      storeIds: ['01945000-0000-7000-8000-000000000001'],
    });
    expect(valid.success).toBe(true);

    const bad = createInvitationRequestSchema.safeParse({
      email: 'cajero@ejemplo.cl',
      roles: ['cashier'],
      storeIds: ['not-a-uuid'],
    });
    expect(bad.success).toBe(false);
  });
});

describe('esquemas del catálogo', () => {
  const issuePaths = (result: {
    error?: { issues: { path: PropertyKey[] }[] };
  }) => result.error?.issues.map((issue) => issue.path.join('.'));

  it('limpia el nombre y exige algo visible', () => {
    expect(
      createCategoryRequestSchema.parse({ name: '  Lácteos   y  más ' }),
    ).toEqual({ name: 'Lácteos y más' });
    expect(
      createCategoryRequestSchema.safeParse({ name: '\u2800' }).success,
    ).toBe(false);
    expect(
      createCategoryRequestSchema.safeParse({ name: 'a'.repeat(61) }).success,
    ).toBe(false);
  });

  it('crea un producto con códigos normalizados', () => {
    expect(
      createCatalogItemRequestSchema.parse({
        kind: 'product',
        name: 'Leche',
        price: 1190,
        sku: ' lec-1l ',
        barcodes: ['036000291452', '96385074'],
      }),
    ).toEqual({
      kind: 'product',
      name: 'Leche',
      price: 1190,
      sku: 'LEC-1L',
      barcodes: ['0036000291452', '96385074'],
    });
  });

  it('un servicio no acepta campos de producto y puede ir a cotizar', () => {
    const service = {
      kind: 'service' as const,
      name: 'Tatuaje',
      price: null,
      durationMinutes: 60,
    };
    expect(createCatalogItemRequestSchema.parse(service)).toEqual(service);
    expect(
      createCatalogItemRequestSchema.safeParse({ ...service, barcodes: [] })
        .success,
    ).toBe(false);
    expect(
      createCatalogItemRequestSchema.safeParse({
        kind: 'product',
        name: 'Pan',
        price: null,
      }).success,
    ).toBe(false);
  });

  it.each([
    ['precio decimal', { price: 10.5 }],
    ['precio negativo', { price: -1 }],
    ['IVA distinto de 19 o 0', { taxRate: 10 }],
    ['unidad desconocida', { unit: 'caja' }],
  ])('rechaza %s', (_case, field) => {
    expect(
      createCatalogItemRequestSchema.safeParse({
        kind: 'product',
        name: 'Pan',
        price: 100,
        ...field,
      }).success,
    ).toBe(false);
  });

  it('informa el código inválido o repetido en su índice (R11)', () => {
    const result = barcodeListSchema.safeParse([
      '036000291452',
      '0036000291452',
      '123',
    ]);
    expect(result.success).toBe(false);
    expect(issuePaths(result)).toEqual(['1', '2']);
  });

  it('limita la cantidad de códigos', () => {
    const codes = Array.from({ length: 11 }, (_, index) =>
      `0000000${index}`.slice(-8),
    );
    expect(barcodeListSchema.safeParse(codes).success).toBe(false);
  });

  it('un sku vacío lo quita y uno mal formado falla', () => {
    expect(skuSchema.parse('  ')).toBeNull();
    expect(skuSchema.parse(null)).toBeNull();
    expect(skuSchema.safeParse('-abc').success).toBe(false);
    expect(skuSchema.safeParse('a b').success).toBe(false);
    expect(skuSchema.safeParse('A'.repeat(41)).success).toBe(false);
  });

  it('los PATCH exigen revisión y no cruzan campos de otro tipo', () => {
    expect(
      updateProductRequestSchema.parse({ price: 900, revision: 2 }),
    ).toEqual({ price: 900, revision: 2 });
    expect(updateProductRequestSchema.safeParse({ price: 900 }).success).toBe(
      false,
    );
    expect(
      updateServiceRequestSchema.safeParse({ unit: 'kg', revision: 1 }).success,
    ).toBe(false);
    expect(
      updateProductRequestSchema.safeParse({ kind: 'service', revision: 1 })
        .success,
    ).toBe(false);
  });

  it('valida filtros, precio por local y búsqueda por código', () => {
    expect(
      catalogItemQuerySchema.parse({
        q: '  pan  ',
        limit: '20',
        active: 'all',
      }),
    ).toEqual({ q: 'pan', limit: 20, active: 'all' });
    expect(catalogItemQuerySchema.safeParse({ categoryId: 'x' }).success).toBe(
      false,
    );
    expect(catalogItemQuerySchema.parse({ categoryId: 'none' })).toEqual({
      categoryId: 'none',
    });
    expect(setStorePriceRequestSchema.safeParse({ price: 1.5 }).success).toBe(
      false,
    );
    expect(catalogLookupQuerySchema.safeParse({ code: '' }).success).toBe(
      false,
    );
  });
});
