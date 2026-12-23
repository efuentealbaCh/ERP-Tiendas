import {
  AUDIT_ACTIONS,
  AUDIT_ALLOWED_FIELDS,
  AUDIT_ENTITIES,
} from '@app/types';
import { describe, expect, it } from 'vitest';
import {
  ACTION_LABELS,
  describeActing,
  describeChanges,
  ENTITY_LABELS,
} from './audit';

const context = { storeNames: new Map([['s1', 'Centro']]) };

describe('etiquetas', () => {
  it('toda acción y entidad tiene una etiqueta en español', () => {
    for (const action of AUDIT_ACTIONS) {
      expect(ACTION_LABELS[action]).toMatch(/\S/);
    }
    for (const entity of AUDIT_ENTITIES) {
      expect(ENTITY_LABELS[entity]).toMatch(/\S/);
    }
  });

  it('todo campo auditable tiene texto o se oculta a propósito', () => {
    const hidden = ['userId', 'invitationId', 'membershipId'];
    for (const field of Object.values(AUDIT_ALLOWED_FIELDS).flat()) {
      const [line] = describeChanges(
        { before: null, after: { [field]: 'x' } },
        context,
      );
      if (hidden.includes(field)) expect(line).toBeUndefined();
      else expect(line?.label).not.toBe(field);
    }
  });
});

describe('describeChanges', () => {
  it('muestra antes y después con valores legibles', () => {
    expect(
      describeChanges(
        {
          before: { roles: ['cashier'], storeIds: [], active: true },
          after: {
            roles: ['manager', 'stock'],
            storeIds: ['s1'],
            active: false,
          },
        },
        context,
      ),
    ).toEqual([
      {
        field: 'roles',
        label: 'Roles',
        before: 'Cajero',
        after: 'Administrador, Bodega',
      },
      { field: 'storeIds', label: 'Locales', before: 'Todos', after: 'Centro' },
      { field: 'active', label: 'Activo', before: 'Sí', after: 'No' },
    ]);
  });

  it('traduce estado, módulo y valores vacíos', () => {
    expect(
      describeChanges(
        { before: { status: 'active' }, after: { status: 'suspended' } },
        context,
      ),
    ).toEqual([
      {
        field: 'status',
        label: 'Estado',
        before: 'Activo',
        after: 'Suspendido',
      },
    ]);
    expect(
      describeChanges(
        { before: null, after: { module: 'pos', rut: null } },
        context,
      ),
    ).toEqual([
      { field: 'module', label: 'Módulo', before: null, after: 'Caja' },
      { field: 'rut', label: 'RUT', before: null, after: '—' },
    ]);
  });

  it('muestra el RUT formateado y la fecha en hora de Chile', () => {
    const [rut, expires] = describeChanges(
      {
        before: null,
        after: { rut: '12345678-5', expiresAt: '2026-11-30T15:00:00.000Z' },
      },
      context,
    );
    expect(rut?.after).toBe('12.345.678-5');
    expect(expires?.after).toContain('12:00');
  });

  it('no muestra el id de un local desconocido', () => {
    const [line] = describeChanges(
      { before: null, after: { storeId: 'otro' } },
      context,
    );
    expect(line?.after).toBe('Otro local');
  });

  it('sin datos no hay líneas', () => {
    expect(describeChanges({ before: null, after: null }, context)).toEqual([]);
  });
});

describe('catálogo', () => {
  it('muestra montos, unidad, IVA y la categoría por su nombre', () => {
    const lines = describeChanges(
      {
        before: { price: 1990, taxRate: 19, unit: 'unit', categoryId: 'c1' },
        after: { price: 12990, taxRate: 0, unit: 'kg', categoryId: 'c2' },
      },
      { ...context, categoryNames: new Map([['c1', 'Lácteos']]) },
    );
    expect(lines).toEqual([
      { field: 'price', label: 'Precio', before: '$1.990', after: '$12.990' },
      { field: 'taxRate', label: 'IVA', before: '19 %', after: 'Exento' },
      { field: 'unit', label: 'Unidad', before: 'Unidad', after: 'Kilo' },
      {
        field: 'categoryId',
        label: 'Categoría',
        before: 'Lácteos',
        after: 'Otra categoría',
      },
    ]);
  });
});

describe('describeActing', () => {
  it.each([
    [null, null],
    ['s1', 'con PIN en Centro'],
    ['s9', 'con PIN en otro local'],
  ])('local %s', (storeId, expected) => {
    expect(describeActing(storeId, context)).toBe(expected);
  });
});
