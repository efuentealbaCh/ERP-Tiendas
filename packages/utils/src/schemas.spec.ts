import { describe, expect, it } from 'bun:test';
import {
  auditQuerySchema,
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
