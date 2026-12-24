import {
  describe,
  expect,
  it,
  beforeAll,
  afterAll,
  beforeEach,
} from 'bun:test';
/**
 * Lectura del registro de auditoría (diseño de la fase 1, sección 10): quién ve
 * qué, filtros y paginación por cursor, por HTTP contra PostgreSQL real.
 */
import {
  BusinessApi,
  type Browser,
  type TestBusiness,
} from '../../../test/support/business-api';

let api: BusinessApi;
let A: TestBusiness;
let B: TestBusiness;
let north: string;

beforeAll(async () => {
  api = await BusinessApi.start();
  A = await api.createBusiness();
  B = await api.createBusiness();
  north = await api.createStore(A.id, 'Sucursal Norte');
});

afterAll(async () => {
  await api?.stop();
});

beforeEach(async () => {
  // El registro es de solo inserción: solo el superusuario lo vacía.
  await api.sql('ALTER TABLE audit_log DISABLE TRIGGER audit_log_no_truncate');
  await api.sql('TRUNCATE audit_log');
  await api.sql('ALTER TABLE audit_log ENABLE TRIGGER audit_log_no_truncate');
});

interface Seed {
  at: string;
  businessId?: string;
  storeId?: string | null;
  action?: string;
  entity?: string;
  entityId?: string | null;
  actorUserId?: string;
  reason?: string;
}

/** Escribe una entrada; `reason` sirve de etiqueta para reconocerla. */
async function seed(label: string, entry: Seed): Promise<string> {
  const [row] = await api.sql<{ id: string }>(
    `INSERT INTO audit_log (business_id, store_id, at, actor_kind, actor_name,
       action, entity, entity_id, reason, actor_user_id)
     VALUES ($1, $2, $3, 'member', 'Dueña', $4, $5, $6, $7, $8) RETURNING id`,
    [
      entry.businessId ?? A.id,
      entry.storeId ?? null,
      entry.at,
      entry.action ?? 'store.updated',
      entry.entity ?? 'store',
      entry.entityId ?? null,
      label,
      entry.actorUserId ?? null,
    ],
  );
  return row!.id;
}

const audit = (business: { id: string }, query = '') =>
  `/businesses/${business.id}/audit${query}`;

const labels = (body: { items: { reason: string }[] }) =>
  body.items.map((item) => item.reason);

async function labelsFor(client: Browser, query = '') {
  const reply = await client.get(audit(A, query));
  expect(reply.status).toBe(200);
  return labels(reply.body);
}

/** Una entrada sin local, una por cada local de A y una de B. */
async function seedOnePerPlace() {
  await seed('sin local', { at: '2026-05-01T10:00:00Z' });
  await seed('casa', { at: '2026-05-02T10:00:00Z', storeId: A.storeId });
  await seed('norte', { at: '2026-05-03T10:00:00Z', storeId: north });
  await seed('otro negocio', {
    at: '2026-05-04T10:00:00Z',
    businessId: B.id,
    storeId: B.storeId,
  });
}

describe('isolation between businesses', () => {
  it('answers 404 to the owner of another business', async () => {
    await seedOnePerPlace();
    const intruder = await api.signIn(B.owner);
    const before = await api.snapshot(A.id);

    const reply = await intruder.get(audit(A));

    expect(reply.status).toBe(404);
    expect(reply.body).toMatchObject({ code: 'BUSINESS_NOT_FOUND' });
    expect(await api.snapshot(A.id)).toEqual(before);
  });

  it('gives nothing of another business, whatever the filter', async () => {
    await seedOnePerPlace();
    const owner = await api.signIn(B.owner);

    const all = await owner.get(audit(B));
    const byStore = await owner.get(audit(B, `?storeId=${A.storeId}`));

    expect(labels(all.body)).toEqual(['otro negocio']);
    expect(byStore.body).toEqual({ items: [], nextCursor: null });
  });

  it('does not leak through a cursor made in another business', async () => {
    await seedOnePerPlace();
    const first = await (await api.signIn(A.owner)).get(audit(A, '?limit=1'));
    const owner = await api.signIn(B.owner);

    const reply = await owner.get(audit(B, `?cursor=${first.body.nextCursor}`));

    expect(reply.body.items).toEqual([]);
  });
});

describe('who reads what', () => {
  beforeEach(seedOnePerPlace);

  it('shows the owner the whole business', async () => {
    const owner = await api.signIn(A.owner);

    expect(await labelsFor(owner)).toEqual(['norte', 'casa', 'sin local']);
  });

  it('shows a limited manager only the entries of their stores', async () => {
    const manager = await api.createMember(A.id, ['manager'], [north]);
    const client = await api.signIn(manager);

    expect(await labelsFor(client)).toEqual(['norte']);
    expect(await labelsFor(client, `?storeId=${A.storeId}`)).toEqual([]);
  });

  it('shows a manager of every store all but the entries without one', async () => {
    const manager = await api.createMember(A.id, ['manager']);
    const client = await api.signIn(manager);

    expect(await labelsFor(client)).toEqual(['norte', 'casa']);
  });

  it('closes the audit to an active cashier, even an owner (needs the account)', async () => {
    const device = await api.signIn(A.owner);
    await api.setActingCashier(
      A.owner.id,
      A.id,
      A.storeId,
      A.owner.membershipId,
    );

    const reply = await device.get(audit(A));

    expect(reply.status).toBe(403);
    expect(reply.body).toMatchObject({ code: 'ACCOUNT_REQUIRED' });
    await api.sql(
      `UPDATE sessions SET acting_business_id = NULL, acting_store_id = NULL,
         acting_membership_id = NULL, acting_since = NULL`,
    );
  });

  it.each(['cashier', 'stock', 'reception', 'professional'])(
    'is forbidden to the role %s',
    async (role) => {
      const member = await api.createMember(A.id, [role]);
      const client = await api.signIn(member);

      const reply = await client.get(audit(A));

      expect(reply.status).toBe(403);
      expect(reply.body).toMatchObject({ code: 'FORBIDDEN_ROLE' });
    },
  );

  it('is still readable while the business is suspended', async () => {
    await api.sql("UPDATE businesses SET status = 'suspended' WHERE id = $1", [
      A.id,
    ]);
    const owner = await api.signIn(A.owner);

    expect(await labelsFor(owner)).toHaveLength(3);
    await api.sql("UPDATE businesses SET status = 'active' WHERE id = $1", [
      A.id,
    ]);
  });
});

describe('the entries', () => {
  it('describes what was done by a real change', async () => {
    const owner = await api.signIn(A.owner);
    const created = await owner.post(`/businesses/${A.id}/stores`, {
      name: 'Registrado',
    });

    const reply = await owner.get(audit(A));

    expect(reply.body).toEqual({
      items: [
        {
          id: expect.any(String),
          at: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/),
          storeId: created.body.id,
          actingStoreId: null,
          actor: { kind: 'member', userId: A.owner.id, name: 'Dueña' },
          authorizedBy: null,
          action: 'store.created',
          entity: 'store',
          entityId: created.body.id,
          subject: 'Registrado',
          before: null,
          after: {
            name: 'Registrado',
            address: null,
            timezone: 'America/Santiago',
            active: true,
          },
          reason: null,
        },
      ],
      nextCursor: null,
    });
  });

  it('names the item whose price changed, which the change itself does not', async () => {
    const owner = await api.signIn(A.owner);
    const items = `/businesses/${A.id}/catalog/items`;
    const created = await owner.post(items, {
      kind: 'product',
      name: 'Aceite de oliva',
      price: 5990,
    });
    expect(created.status).toBe(201);
    await owner.patch(`${items}/${created.body.id}`, {
      price: 6490,
      revision: created.body.revision,
    });

    const [item] = (
      await owner.get(audit(A, '?action=catalog_item.price_changed'))
    ).body.items;

    expect(item).toMatchObject({
      subject: 'Aceite de oliva',
      before: { price: 5990 },
      after: { price: 6490 },
    });
  });

  it('includes who authorized it and what the platform did', async () => {
    await api.sql(
      `INSERT INTO audit_log (business_id, actor_kind, actor_name, action,
         entity, entity_id, authorized_by_user_id, authorized_by_name)
       VALUES ($1, 'platform', 'Plataforma', 'business.suspended', 'business',
         $1, $2, 'Quien autoriza')`,
      [A.id, B.owner.id],
    );
    const owner = await api.signIn(A.owner);

    const [item] = (await owner.get(audit(A))).body.items;

    expect(item.actor).toEqual({
      kind: 'platform',
      userId: null,
      name: 'Plataforma',
    });
    expect(item.authorizedBy).toEqual({
      userId: B.owner.id,
      name: 'Quien autoriza',
    });
  });
});

describe('filters', () => {
  const ENTITY_ID = '0193f1a2-0000-7000-8000-000000000042';

  beforeEach(async () => {
    await seed('creado', {
      at: '2026-05-01T10:00:00Z',
      storeId: north,
      action: 'store.created',
      entityId: ENTITY_ID,
    });
    await seed('editado', {
      at: '2026-05-02T10:00:00Z',
      storeId: A.storeId,
      entityId: A.storeId,
    });
    await seed('negocio', {
      at: '2026-05-03T10:00:00Z',
      action: 'business.updated',
      entity: 'business',
      entityId: A.id,
      actorUserId: A.owner.id,
    });
  });

  it.each<[string, () => string, string[]]>([
    ['storeId', () => `?storeId=${north}`, ['creado']],
    ['entity', () => '?entity=store', ['editado', 'creado']],
    ['entityId', () => `?entityId=${ENTITY_ID}`, ['creado']],
    ['action', () => '?action=business.updated', ['negocio']],
    ['area', () => '?area=business', ['negocio', 'editado', 'creado']],
    ['area without entries', () => '?area=team', []],
    ['actorUserId', () => `?actorUserId=${A.owner.id}`, ['negocio']],
    [
      'several at once',
      () => `?entity=store&storeId=${A.storeId}&action=store.created`,
      [],
    ],
  ])('filters by %s', async (_case, query, expected) => {
    const owner = await api.signIn(A.owner);

    expect(await labelsFor(owner, query())).toEqual(expected);
  });

  it('takes from and to as whole days in Santiago, both included', async () => {
    await api.sql(
      'ALTER TABLE audit_log DISABLE TRIGGER audit_log_no_truncate',
    );
    await api.sql('TRUNCATE audit_log');
    await api.sql('ALTER TABLE audit_log ENABLE TRIGGER audit_log_no_truncate');
    // En marzo Santiago está en UTC-3.
    await seed('antes', { at: '2026-03-10T02:59:59.999999Z' });
    await seed('inicio', { at: '2026-03-10T03:00:00Z' });
    await seed('final', { at: '2026-03-11T02:59:59.999999Z' });
    await seed('despues', { at: '2026-03-11T03:00:00Z' });
    const owner = await api.signIn(A.owner);

    expect(await labelsFor(owner, '?from=2026-03-10&to=2026-03-10')).toEqual([
      'final',
      'inicio',
    ]);
    expect(await labelsFor(owner, '?from=2026-03-11')).toEqual(['despues']);
    expect(await labelsFor(owner, '?to=2026-03-09')).toEqual(['antes']);
  });

  it.each([
    '?limit=0',
    '?limit=101',
    '?limit=abc',
    '?limit=1.5',
    '?storeId=centro',
    '?entityId=1',
    '?entity=sale',
    '?area=ventas',
    '?actorUserId=1',
    '?action=sale.voided',
    '?from=2026-02-30',
    '?from=ayer',
    '?to=2026-13-01',
    '?from=0000-01-01',
    '?cursor=no-es-un-cursor',
    '?entity=store&entity=business',
    `?businessId=0193f1a2-0000-7000-8000-000000000042`,
  ])('answers VALIDATION_FAILED to %s', async (query) => {
    const owner = await api.signIn(A.owner);

    const reply = await owner.get(audit(A, query));

    expect(reply.status).toBe(400);
    expect(reply.body).toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it.each([
    ['an impossible date', ['2026-02-30T00:00:00.000000Z', 'ID']],
    ['an id that is not one', ['2026-02-01T00:00:00.000000Z', 'x']],
    ['another shape', { at: 'x' }],
  ])('rejects a forged cursor with %s', async (_case, value) => {
    const cursor = Buffer.from(
      JSON.stringify(value).replace('"ID"', `"${A.id}"`),
    ).toString('base64url');
    const owner = await api.signIn(A.owner);

    const reply = await owner.get(audit(A, `?cursor=${cursor}`));

    expect(reply.body).toMatchObject({ code: 'VALIDATION_FAILED' });
  });
});

describe('cursor pagination', () => {
  /** Recorre todas las páginas y devuelve las etiquetas en orden. */
  async function walk(client: Browser, limit: number) {
    const seen: string[] = [];
    let query = `?limit=${limit}`;
    for (let page = 0; page < 20; page += 1) {
      const { body } = await client.get(audit(A, query));
      expect(body.items.length).toBeLessThanOrEqual(limit);
      seen.push(...labels(body));
      if (!body.nextCursor) return seen;
      query = `?limit=${limit}&cursor=${body.nextCursor}`;
    }
    throw new Error('The pages never ended');
  }

  // Entradas de una misma transacción (mismo instante) y otras separadas por un
  // microsegundo, que una fecha de JavaScript no distingue.
  async function seedClose() {
    const same = '2026-05-01T10:00:00.000500Z';
    const ids = [
      await seed('igual-1', { at: same }),
      await seed('igual-2', { at: same }),
      await seed('igual-3', { at: same }),
    ];
    await seed('micro-antes', { at: '2026-05-01T10:00:00.000499Z' });
    await seed('micro-despues', { at: '2026-05-01T10:00:00.000501Z' });
    // A igual instante, de mayor a menor id.
    const tied = ids
      .map((id, index) => [id, `igual-${index + 1}`] as const)
      .sort(([a], [b]) => (a < b ? 1 : -1))
      .map(([, label]) => label);
    return ['micro-despues', ...tied, 'micro-antes'];
  }

  it.each([1, 2, 5])(
    'visits every entry once, newest first, with pages of %i',
    async (limit) => {
      const expected = await seedClose();
      const owner = await api.signIn(A.owner);

      expect(await walk(owner, limit)).toEqual(expected);
    },
  );

  it('does not move when new entries arrive', async () => {
    await seed('vieja', { at: '2026-05-01T10:00:00Z' });
    await seed('media', { at: '2026-05-02T10:00:00Z' });
    const owner = await api.signIn(A.owner);
    const first = await owner.get(audit(A, '?limit=1'));
    await seed('nueva', { at: '2026-05-03T10:00:00Z' });

    const second = await owner.get(
      audit(A, `?limit=1&cursor=${first.body.nextCursor}`),
    );

    expect(labels(second.body)).toEqual(['vieja']);
    expect(second.body.nextCursor).toBeNull();
  });

  it('gives 50 entries when no limit is asked', async () => {
    await api.sql(
      `INSERT INTO audit_log (business_id, actor_kind, actor_name, action, entity)
       SELECT $1, 'system', 'Sistema', 'store.updated', 'store'
       FROM generate_series(1, 51)`,
      [A.id],
    );
    const owner = await api.signIn(A.owner);

    const { body } = await owner.get(audit(A));

    expect(body.items).toHaveLength(50);
    expect(body.nextCursor).toEqual(expect.any(String));
  });
});
