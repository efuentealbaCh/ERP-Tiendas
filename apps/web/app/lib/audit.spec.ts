import {
  AUDIT_ACTIONS,
  AUDIT_ALLOWED_FIELDS,
  type AuditEntryDto,
} from '@app/types';
import { describe, expect, it } from 'vitest';
import {
  ACTION_LABELS,
  areaOf,
  AREAS,
  describeActing,
  describeChanges,
  describeEntry,
  groupEntries,
  summarize,
} from './audit';

const context = { storeNames: new Map([['s1', 'Centro']]) };

describe('etiquetas', () => {
  it('toda acción tiene una etiqueta y un área', () => {
    for (const action of AUDIT_ACTIONS) {
      expect(ACTION_LABELS[action]).toMatch(/\S/);
      expect(AREAS.map(({ area }) => area)).toContain(areaOf(action));
    }
  });

  it('todo campo auditable tiene texto o se oculta a propósito', () => {
    const hidden = ['userId', 'invitationId', 'membershipId'];
    for (const field of Object.values(AUDIT_ALLOWED_FIELDS).flat()) {
      const [line] = describeChanges(
        { action: 'business.updated', before: null, after: { [field]: 'x' } },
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
          action: 'business.updated',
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
        {
          action: 'business.updated',
          before: { status: 'active' },
          after: { status: 'suspended' },
        },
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
        {
          action: 'business.updated',
          before: null,
          after: { module: 'pos', rut: null },
        },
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
        action: 'business.updated',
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
      { action: 'business.updated', before: null, after: { storeId: 'otro' } },
      context,
    );
    expect(line?.after).toBe('Otro local');
  });

  it('omite lo que la acción ya dice, y nada más', () => {
    const locked = (value: boolean) =>
      describeChanges(
        {
          action: 'member_pin.locked',
          before: null,
          after: { storeId: 's1', locked: value },
        },
        context,
      ).map(({ field }) => field);
    expect(locked(true)).toEqual(['storeId']);
    expect(locked(false)).toEqual(['storeId', 'locked']);
  });

  it('sin datos no hay líneas', () => {
    expect(
      describeChanges(
        { action: 'business.updated', before: null, after: null },
        context,
      ),
    ).toEqual([]);
  });
});

describe('catálogo', () => {
  it('muestra montos, unidad, IVA y la categoría por su nombre', () => {
    const lines = describeChanges(
      {
        action: 'business.updated',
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

describe('describeEntry', () => {
  const read = (
    subject: string | null,
    before: AuditEntryDto['before'],
    after: AuditEntryDto['after'],
  ) => {
    const text = describeEntry(
      { action: 'catalog_item.updated', subject, before, after },
      context,
    );
    return [text.subject, summarize(text.changes)];
  };

  it('nombra el ítem aunque el registro guarde solo su precio', () => {
    expect(read('Palta', { price: 2190 }, { price: 2290 })).toEqual([
      'Palta',
      'Precio $2.190 → $2.290',
    ]);
  });

  it('sin nombre actual usa el que quedó escrito, una sola vez', () => {
    expect(read(null, null, { name: 'Palta', sku: 'P1' })).toEqual([
      'Palta',
      'SKU P1',
    ]);
  });

  it('muestra el nombre de entonces si después cambió', () => {
    expect(read('Palta hass', null, { name: 'Palta' })).toEqual([
      'Palta hass',
      'Nombre Palta',
    ]);
  });
});

describe('groupEntries', () => {
  const entry = (
    id: string,
    over: Partial<AuditEntryDto> = {},
  ): AuditEntryDto => ({
    id,
    at: '2026-12-15T17:00:00.000Z',
    storeId: null,
    actingStoreId: null,
    actor: { kind: 'member', userId: 'u1', name: 'Ana' },
    authorizedBy: null,
    action: 'catalog_item.price_changed',
    entity: 'catalog_item',
    entityId: id,
    subject: id,
    before: null,
    after: null,
    reason: null,
    ...over,
  });
  const ids = (entries: AuditEntryDto[]) =>
    groupEntries(entries).map((run) => run.map(({ id }) => id).join(''));

  it('junta desde tres seguidos iguales', () => {
    expect(ids([entry('a'), entry('b')])).toEqual(['a', 'b']);
    expect(ids([entry('a'), entry('b'), entry('c')])).toEqual(['abc']);
  });

  it.each<[string, Partial<AuditEntryDto>]>([
    ['otra acción', { action: 'catalog_item.updated' }],
    ['otra persona', { actor: { kind: 'member', userId: 'u2', name: 'Ana' } }],
    ['otro local', { storeId: 's1' }],
    // Las 23:30 del 14 en Chile: el mismo día en UTC, otro para el negocio.
    ['otro día en Chile', { at: '2026-12-15T02:30:00.000Z' }],
  ])('%s corta el grupo', (_, over) => {
    expect(ids([entry('a'), entry('b'), entry('c'), entry('d', over)])).toEqual(
      ['abc', 'd'],
    );
  });
});
