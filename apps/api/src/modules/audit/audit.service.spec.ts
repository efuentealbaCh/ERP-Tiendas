import { describe, expect, it } from 'bun:test';
import { AUDIT_ALLOWED_FIELDS, AUDIT_ENTITIES } from '@app/types';
import type { Tx } from '../../infra/database/tenant-db';
import { runDomain } from '../../infra/effect';
import type { AuditRow } from './audit.repository';
import {
  InvalidAuditValueError,
  makeAuditService,
  type AuditEntry,
} from './audit.service';

const tx = {} as Tx;

const ENTRY: AuditEntry = {
  businessId: '0193f1a2-0000-7000-8000-000000000001',
  actor: { kind: 'member', userId: null, name: 'Dueña' },
  action: 'store.updated',
  entity: 'store',
};

/** Registra `entry` y devuelve la fila que se guardaría. */
async function recorded(entry: Partial<AuditEntry>): Promise<AuditRow> {
  const rows: AuditRow[] = [];
  const service = makeAuditService({
    insert: async (_tx, row) => {
      rows.push(row);
    },
  });
  await runDomain(service.record(tx, { ...ENTRY, ...entry }));
  expect(rows).toHaveLength(1);
  return rows[0]!;
}

/** Campos que nunca pueden quedar en el registro. */
const SECRETS = {
  password: 'x',
  passwordHash: 'x',
  pin: '1234',
  pinHash: 'x',
  token: 'x',
  tokenHash: 'x',
  email: 'persona@ejemplo.cl',
  phone: '+56912345678',
  customerName: 'Persona',
  cardNumber: '4111111111111111',
};

describe('AuditService.record', () => {
  it.each([...AUDIT_ENTITIES])(
    'keeps no secret or personal data of a %s',
    async (entity) => {
      const row = await recorded({
        entity,
        before: SECRETS,
        after: SECRETS,
      });

      expect(row.before).toBeNull();
      expect(row.after).toBeNull();
    },
  );

  it('has no secret or personal field in the allow-list', () => {
    const allowed = Object.values(AUDIT_ALLOWED_FIELDS).flat() as string[];

    expect(allowed.filter((field) => field in SECRETS)).toEqual([]);
  });

  it('drops the fields outside the list of the entity', async () => {
    const row = await recorded({
      after: { name: 'Casa', nameKey: 'casa', pinHash: 'x', roles: ['owner'] },
    });

    expect(row.after).toEqual({ name: 'Casa' });
  });

  it('keeps only what changed when given both states', async () => {
    const row = await recorded({
      before: { name: 'Casa', address: null, timezone: 'UTC', active: true },
      after: { name: 'Centro', address: null, timezone: 'UTC', active: true },
    });

    expect(row).toMatchObject({
      before: { name: 'Casa' },
      after: { name: 'Centro' },
    });
  });

  it('compares lists and dates by value', async () => {
    const expiresAt = '2026-12-01T10:00:00.000Z';
    const row = await recorded({
      entity: 'invitation',
      before: {
        roles: ['cashier'],
        storeIds: [],
        expiresAt: new Date(expiresAt),
        sentCount: 1,
      },
      after: { roles: ['cashier'], storeIds: [], expiresAt, sentCount: 2 },
    });

    expect(row.before).toEqual({ sentCount: 1 });
    expect(row.after).toEqual({ sentCount: 2 });
  });

  it('keeps every allowed field when given one state', async () => {
    const row = await recorded({
      entity: 'business_module',
      after: { module: 'pos', enabled: false, extra: undefined },
    });

    expect(row.before).toBeNull();
    expect(row.after).toEqual({ module: 'pos', enabled: false });
  });

  it.each([
    ['an object', { name: { pin: '1234' } }],
    ['a list with objects', { name: [{ pin: '1234' }] }],
  ])(
    'rejects %s under an allowed field and saves nothing',
    async (_c, after) => {
      let saved = false;
      const service = makeAuditService({
        insert: async () => {
          saved = true;
        },
      });

      const error = await runDomain(
        service.record(tx, { ...ENTRY, after }),
      ).catch((reason: unknown) => reason);

      expect(error).toBeInstanceOf(InvalidAuditValueError);
      expect((error as Error).message).not.toContain('1234');
      expect(saved).toBe(false);
    },
  );

  it('turns what is missing into null', async () => {
    await expect(recorded({})).resolves.toMatchObject({
      storeId: null,
      authorizedByUserId: null,
      authorizedByName: null,
      entityId: null,
      before: null,
      after: null,
      reason: null,
      requestId: null,
    });
  });

  it('copies who authorized the change', async () => {
    await expect(
      recorded({ authorizedBy: { userId: 'u', name: 'Administradora' } }),
    ).resolves.toMatchObject({
      authorizedByUserId: 'u',
      authorizedByName: 'Administradora',
    });
  });

  it('lets a failed insert reach the caller, so the change rolls back', async () => {
    const service = makeAuditService({
      insert: async () => {
        throw new Error('insert failed');
      },
    });

    await expect(runDomain(service.record(tx, ENTRY))).rejects.toThrow(
      'insert failed',
    );
  });
});
