import { describe, expect, it, beforeAll, afterAll } from 'bun:test';
/**
 * Requisitos de la política `business` que ninguna ruta de la fase usa todavía
 * (módulo apagado, local inactivo al escribir y exigir la cuenta). Se prueban
 * con rutas que solo existen aquí, sobre los controles de acceso reales.
 */
import { createServer, type Server } from 'node:http';
import type { Pool } from 'pg';
import {
  APP_URL,
  BusinessApi,
  JWT_SECRET,
  type TestBusiness,
} from '../../../test/support/business-api';
import { captureLogger } from '../../../test/support/capture-logger';
import { createExpressApp } from '../../http/express-app';
import { closeHttpServer, listen } from '../../http/http-server';
import type { BusinessRequirement, Route } from '../../http/routes';
import {
  closePostgresPool,
  createPostgresPool,
} from '../../infra/database/postgres';
import { PlatformDb, TenantDb } from '../../infra/database/tenant-db';
import {
  closeValkeyClient,
  createValkeyClient,
  type ValkeyClient,
} from '../../infra/valkey/valkey';
import { createServices } from '../../services';

let api: BusinessApi;
let pool: Pool;
let valkey: ValkeyClient;
let server: Server;
let base: string;
let A: TestBusiness;
let B: TestBusiness;

const probe = (
  method: Route['method'],
  path: Route['path'],
  business: BusinessRequirement,
): Route => ({
  method,
  path,
  policy: { business },
  handler: (_request, response, context) => {
    response.json({
      storeId: context.business!.storeId,
      storeIds: context.business!.storeIds,
      roles: context.business!.roles,
    });
  },
});

const STORE = '/businesses/:businessId/stores/:storeId';

const routes: Route[] = [
  probe('get', '/businesses/:businessId/probe/inventory', {
    module: 'inventory',
    action: 'inventory.view',
  }),
  probe('post', '/businesses/:businessId/probe/inventory', {
    module: 'inventory',
    action: 'inventory.view',
  }),
  probe('get', `${STORE}/probe`, { store: true }),
  probe('post', `${STORE}/probe`, { store: true }),
  probe('post', '/businesses/:businessId/probe/account', { account: true }),
  {
    method: 'post',
    path: `${STORE}/probe/identity`,
    policy: { business: { store: true } },
    handler: (_request, response, context) => {
      const { userId, actorName, membershipId } = context.business!;
      response.json({ userId, actorName, membershipId });
    },
  },
];

beforeAll(async () => {
  api = await BusinessApi.start();
  const { logger } = captureLogger();
  pool = createPostgresPool(api.postgres.url('erp_app'), logger);
  valkey = createValkeyClient(api.valkey.url(), logger);
  const { access } = createServices({
    env: { NODE_ENV: 'test', APP_URL, BETTER_AUTH_SECRET: JWT_SECRET },
    postgres: pool,
    tenantDb: new TenantDb(pool),
    platformDb: new PlatformDb(pool),
    emails: { send: async () => 'queued' },
    media: {} as never,
    valkey,
    logger,
    healthTimeoutMs: 1_000,
    rateLimitTimeoutMs: 1_000,
  });
  server = createServer(createExpressApp(routes, logger, access));
  const { port } = await listen(server, 0, '127.0.0.1');
  base = `http://127.0.0.1:${port}/api`;
  A = await api.createBusiness();
  B = await api.createBusiness();
});

afterAll(async () => {
  if (server) await closeHttpServer(server, 100);
  if (valkey) await closeValkeyClient(valkey, 1_000);
  if (pool) await closePostgresPool(pool, 1_000);
  await api?.stop();
});

const setModule = (businessId: string, enabled: boolean) =>
  api.sql(
    `INSERT INTO business_modules (business_id, module, enabled)
     VALUES ($1, 'inventory', $2)
     ON CONFLICT (business_id, module) DO UPDATE SET enabled = $2`,
    [businessId, enabled],
  );

describe('a route of a module', () => {
  it.each(['GET', 'POST'])(
    'answers MODULE_DISABLED to %s while the module has no row',
    async (method) => {
      const business = await api.createBusiness();
      const owner = await api.signIn(business.owner, base);

      const reply = await owner.request(
        method,
        `/businesses/${business.id}/probe/inventory`,
      );

      expect(reply.status).toBe(403);
      expect(reply.body).toEqual({
        statusCode: 403,
        code: 'MODULE_DISABLED',
        message: expect.any(String),
        details: { module: 'inventory' },
      });
    },
  );

  it('works while on and stops as soon as it is turned off', async () => {
    const business = await api.createBusiness();
    const owner = await api.signIn(business.owner, base);
    const url = `/businesses/${business.id}/probe/inventory`;

    await setModule(business.id, true);
    const on = await owner.get(url);
    await setModule(business.id, false);
    const off = await owner.get(url);

    expect(on.status).toBe(200);
    expect(off.body).toMatchObject({ code: 'MODULE_DISABLED' });
  });

  it('follows the module of its own business only', async () => {
    await setModule(B.id, true);
    await setModule(A.id, false);
    const owner = await api.signIn(A.owner, base);

    const reply = await owner.get(`/businesses/${A.id}/probe/inventory`);

    expect(reply.body).toMatchObject({ code: 'MODULE_DISABLED' });
  });

  it('hides itself from non-members, on or off', async () => {
    const intruder = await api.signIn(B.owner, base);
    for (const enabled of [false, true]) {
      await setModule(A.id, enabled);

      const reply = await intruder.get(`/businesses/${A.id}/probe/inventory`);

      expect(reply.status).toBe(404);
      expect(reply.body).toMatchObject({ code: 'BUSINESS_NOT_FOUND' });
    }
  });

  it('says the module is off before looking at the role', async () => {
    const business = await api.createBusiness();
    const cashier = await api.createMember(business.id, ['cashier']);
    const client = await api.signIn(cashier, base);
    const url = `/businesses/${business.id}/probe/inventory`;

    const off = await client.get(url);
    await setModule(business.id, true);
    const on = await client.get(url);

    expect(off.body).toMatchObject({ code: 'MODULE_DISABLED' });
    expect(on.body).toMatchObject({ code: 'FORBIDDEN_ROLE' });
  });
});

describe('a route of a store', () => {
  const url = (business: string, store: string) =>
    `/businesses/${business}/stores/${store}/probe`;

  it('lets a member of every store in', async () => {
    const owner = await api.signIn(A.owner, base);

    const reply = await owner.get(url(A.id, A.storeId));

    expect(reply.body).toEqual({
      storeId: A.storeId,
      storeIds: [],
      roles: ['owner'],
    });
  });

  it.each(['GET', 'POST'])(
    'answers 404 to %s with a store of another business',
    async (method) => {
      const owner = await api.signIn(B.owner, base);

      const reply = await owner.request(method, url(B.id, A.storeId));

      expect(reply.status).toBe(404);
      expect(reply.body).toMatchObject({ code: 'STORE_NOT_FOUND' });
    },
  );

  it('answers 404 to a store outside those of the membership', async () => {
    const other = await api.createStore(A.id, 'Sucursal Norte');
    const limited = await api.createMember(A.id, ['manager'], [other]);
    const client = await api.signIn(limited, base);

    expect((await client.get(url(A.id, other))).status).toBe(200);
    expect((await client.get(url(A.id, A.storeId))).body).toMatchObject({
      code: 'STORE_NOT_FOUND',
    });
  });

  it('answers 404 to a store id that is not an id', async () => {
    const owner = await api.signIn(A.owner, base);

    const reply = await owner.get(url(A.id, 'centro'));

    expect(reply.body).toMatchObject({ code: 'STORE_NOT_FOUND' });
  });

  it('reads an inactive store but does not write in it', async () => {
    const closed = await api.createStore(A.id, 'Cerrado', false);
    const owner = await api.signIn(A.owner, base);

    const read = await owner.get(url(A.id, closed));
    const write = await owner.request('POST', url(A.id, closed));

    expect(read.status).toBe(200);
    expect(write.status).toBe(409);
    expect(write.body).toMatchObject({ code: 'STORE_INACTIVE' });
  });

  it('with an active cashier, only reaches the store of the cashier', async () => {
    const business = await api.createBusiness();
    const other = await api.createStore(business.id, 'Sucursal Norte');
    const cashier = await api.createMember(business.id, ['cashier']);
    const device = await api.signIn(business.owner, base);
    await api.setActingCashier(
      business.owner.id,
      business.id,
      business.storeId,
      cashier.membershipId,
    );

    const own = await device.get(url(business.id, business.storeId));
    const elsewhere = await device.get(url(business.id, other));

    expect(own.body).toEqual({
      storeId: business.storeId,
      storeIds: [business.storeId],
      roles: ['cashier'],
    });
    expect(elsewhere.status).toBe(404);
    expect(elsewhere.body).toMatchObject({ code: 'STORE_NOT_FOUND' });
  });
});

describe('a write with an active cashier', () => {
  it('is signed as the cashier, not as who opened the session', async () => {
    const business = await api.createBusiness();
    const cashier = await api.createMember(business.id, ['owner'], [], 'Caja');
    const device = await api.signIn(business.owner, base);
    await api.setActingCashier(
      business.owner.id,
      business.id,
      business.storeId,
      cashier.membershipId,
    );

    const reply = await device.request(
      'POST',
      `/businesses/${business.id}/stores/${business.storeId}/probe/identity`,
    );

    expect(reply.body).toEqual({
      userId: cashier.id,
      actorName: 'Caja',
      membershipId: cashier.membershipId,
    });
  });
});

describe('a route that needs the account', () => {
  it('is closed to an active cashier, after hiding it from strangers', async () => {
    const business = await api.createBusiness();
    const url = `/businesses/${business.id}/probe/account`;
    const owner = await api.signIn(business.owner, base);
    const intruder = await api.signIn(B.owner, base);

    const before = await owner.request('POST', url);
    await api.setActingCashier(
      business.owner.id,
      business.id,
      business.storeId,
      business.owner.membershipId,
    );
    const during = await owner.request('POST', url);
    const stranger = await intruder.request('POST', url);

    expect(before.status).toBe(200);
    expect(during.body).toMatchObject({ code: 'ACCOUNT_REQUIRED' });
    expect(stranger.body).toMatchObject({ code: 'BUSINESS_NOT_FOUND' });
  });
});
