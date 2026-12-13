import { describe, expect, it, mock } from 'bun:test';
import { DrizzleQueryError } from 'drizzle-orm/errors';
import { Cause, Effect, Exit } from 'effect';
import type { PoolClient } from 'pg';
import { dbEffect } from './errors';
import {
  InvalidContextIdError,
  PlatformDb,
  TenantDb,
  type ConnectionSource,
  type Tx,
} from './tenant-db';

const BUSINESS = '0193f1a2-7c4e-7d3a-9b1f-2a6c8e4d5f10';
const USER = '0193f1a2-7c4e-7d3a-9b1f-2a6c8e4d5f11';

interface FakeConnection {
  /** Sentencias recibidas, con sus parámetros. */
  readonly sent: Array<[string, readonly unknown[] | undefined]>;
  /** Argumento con que se devolvió la conexión al pool (`undefined` = sana). */
  released: unknown[];
  connects: number;
}

/**
 * Pool con una sola conexión simulada. `failOn` hace fallar la primera sentencia
 * que empieza con ese texto.
 */
function fakePool(failOn: Record<string, Error> = {}) {
  const state: FakeConnection = { sent: [], released: [], connects: 0 };
  const client = {
    query: (text: string, params?: readonly unknown[]) => {
      state.sent.push([text, params]);
      const failure = Object.entries(failOn).find(([start]) =>
        text.startsWith(start),
      );
      if (failure) {
        delete failOn[failure[0]];
        return Promise.reject(failure[1]);
      }
      return Promise.resolve({ rows: [{ ok: true }], rowCount: null });
    },
    release: (err?: unknown) => void state.released.push(err),
  };
  const pool: ConnectionSource = {
    connect: () => {
      state.connects += 1;
      return Promise.resolve(client as unknown as PoolClient);
    },
  };
  return { pool, state, texts: () => state.sent.map(([text]) => text) };
}

const SET_CONFIG = 'SELECT set_config($1, $2, true)';

describe('TenantDb.run', () => {
  it('rethrows the PostgreSQL error without the query parameters', async () => {
    const cause = new Error('duplicate key value');
    const failed = new DrizzleQueryError('insert', ['ana@example.cl'], cause);

    const run = new TenantDb(fakePool().pool).run(BUSINESS, () =>
      Promise.reject(failed),
    );

    await expect(run).rejects.toBe(cause);
  });

  it('sets app.business_id inside the transaction and commits', async () => {
    const { pool, state } = fakePool();

    const result = await new TenantDb(pool).run(BUSINESS, async (tx) => {
      const { rows, rowCount } = await tx.query('SELECT 1 WHERE $1', [true]);
      return { rows, rowCount };
    });

    expect(result).toEqual({ rows: [{ ok: true }], rowCount: 0 });
    expect(state.sent).toEqual([
      ['BEGIN', undefined],
      [SET_CONFIG, ['app.business_id', BUSINESS]],
      ['SELECT 1 WHERE $1', [true]],
      ['COMMIT', undefined],
    ]);
    expect(state.released).toEqual([undefined]);
  });

  it.each([
    ['empty', ''],
    ['not a UUID', 'abc'],
    ['an injection', `${BUSINESS}'; DROP TABLE x; --`],
    ['surrounded by spaces', ` ${BUSINESS} `],
    ['without dashes', BUSINESS.replaceAll('-', '')],
  ])('refuses a business id that is %s without connecting', async (_c, id) => {
    const { pool, state } = fakePool();

    await expect(
      new TenantDb(pool).run(id, () => Promise.resolve(1)),
    ).rejects.toBeInstanceOf(InvalidContextIdError);
    expect(state.connects).toBe(0);
  });

  it('accepts an upper-case UUID', async () => {
    const { pool, state } = fakePool();

    await new TenantDb(pool).run(BUSINESS.toUpperCase(), () =>
      Promise.resolve(),
    );
    expect(state.sent[1]).toEqual([
      SET_CONFIG,
      ['app.business_id', BUSINESS.toUpperCase()],
    ]);
  });

  it('rolls back, returns the connection and rethrows when the work fails', async () => {
    const { pool, state, texts } = fakePool();
    const failure = new Error('constraint');

    await expect(
      new TenantDb(pool).run(BUSINESS, () => Promise.reject(failure)),
    ).rejects.toBe(failure);
    expect(texts()).toEqual(['BEGIN', SET_CONFIG, 'ROLLBACK']);
    expect(state.released).toEqual([undefined]);
  });

  it('rolls back when COMMIT fails', async () => {
    const failure = new Error('serialization failure');
    const { pool, state, texts } = fakePool({ COMMIT: failure });

    await expect(
      new TenantDb(pool).run(BUSINESS, () => Promise.resolve()),
    ).rejects.toBe(failure);
    expect(texts()).toEqual(['BEGIN', SET_CONFIG, 'COMMIT', 'ROLLBACK']);
    expect(state.released).toEqual([undefined]);
  });

  it('discards the connection when ROLLBACK fails, and keeps the first error', async () => {
    const failure = new Error('work failed');
    const broken = new Error('connection terminated');
    const { pool, state } = fakePool({ ROLLBACK: broken });

    await expect(
      new TenantDb(pool).run(BUSINESS, () => Promise.reject(failure)),
    ).rejects.toBe(failure);
    expect(state.released).toEqual([broken]);
  });

  it('does not run the work if the context cannot be set', async () => {
    const failure = new Error('connection lost');
    const { pool, texts } = fakePool({ 'SELECT set_config': failure });
    const work = mock(() => Promise.resolve());

    await expect(new TenantDb(pool).run(BUSINESS, work)).rejects.toBe(failure);
    expect(work).not.toHaveBeenCalled();
    expect(texts()).toEqual(['BEGIN', SET_CONFIG, 'ROLLBACK']);
  });

  it('refuses queries through the transaction once it ended', async () => {
    const { pool, state } = fakePool();
    const tx = await new TenantDb(pool).run(BUSINESS, (open) =>
      Promise.resolve(open),
    );
    const sent = state.sent.length;

    await expect(tx.query('SELECT 1')).rejects.toThrow(
      'The transaction already ended',
    );
    expect(state.sent).toHaveLength(sent);
  });
});

describe('TenantDb.runAsUser', () => {
  it('sets only app.user_id', async () => {
    const { pool, state } = fakePool();

    await new TenantDb(pool).runAsUser(USER, () => Promise.resolve());

    expect(state.sent).toEqual([
      ['BEGIN', undefined],
      [SET_CONFIG, ['app.user_id', USER]],
      ['COMMIT', undefined],
    ]);
  });

  it('refuses an invalid user id without connecting', async () => {
    const { pool, state } = fakePool();

    await expect(
      new TenantDb(pool).runAsUser('nope', () => Promise.resolve()),
    ).rejects.toThrow(InvalidContextIdError);
    expect(state.connects).toBe(0);
  });
});

type Runner = (
  pool: ConnectionSource,
) => <T>(work: (tx: Tx) => Promise<T>) => Promise<T>;

describe.each<[string, Runner]>([
  [
    'TenantDb.runGlobal',
    (pool) => (work) => new TenantDb(pool).runGlobal(work),
  ],
  ['PlatformDb.run', (pool) => (work) => new PlatformDb(pool).run(work)],
])('%s', (_name, runner) => {
  it('opens a transaction without any context', async () => {
    const { pool, texts } = fakePool();

    await expect(
      runner(pool)(async (tx) => (await tx.query('SELECT 1')).rows),
    ).resolves.toEqual([{ ok: true }]);
    expect(texts()).toEqual(['BEGIN', 'SELECT 1', 'COMMIT']);
  });

  it('rolls back when the work fails', async () => {
    const { pool, texts, state } = fakePool();

    await expect(
      runner(pool)(() => Promise.reject(new Error('x'))),
    ).rejects.toThrow('x');
    expect(texts()).toEqual(['BEGIN', 'ROLLBACK']);
    expect(state.released).toEqual([undefined]);
  });
});

describe('TenantDb.runEffect', () => {
  it('rolls back and preserves a typed failure', async () => {
    const { pool, texts } = fakePool();
    const result = await Effect.runPromiseExit(
      new TenantDb(pool).runEffect(BUSINESS, () => Effect.fail('conflict')),
    );
    expect(result).toEqual(Exit.fail('conflict'));
    expect(texts()).toEqual(['BEGIN', SET_CONFIG, 'ROLLBACK']);
  });
});

describe('Drizzle errors in Effect', () => {
  const EMAIL = 'ana@example.cl';
  const driver = new Error('duplicate key value');
  const failed = () => new DrizzleQueryError('insert', [EMAIL], driver);

  /** Lo que un registro podría escribir de ese fallo. */
  async function written<E>(effect: Effect.Effect<unknown, E>) {
    const exit = await Effect.runPromiseExit(effect);
    if (!Exit.isFailure(exit)) throw new Error('Expected a failure');
    const error = Cause.squash(exit.cause) as { cause?: unknown };
    return {
      error,
      text: `${Cause.pretty(exit.cause)} ${JSON.stringify(exit.cause)}`,
    };
  }

  const db = () => new TenantDb(fakePool().pool);
  const platform = () => new PlatformDb(fakePool().pool);

  it.each<[string, () => Effect.Effect<unknown, unknown>]>([
    ['dbEffect', () => dbEffect(() => Promise.reject(failed()))],
    [
      'runEffect with a failed query',
      () =>
        db().runEffect(BUSINESS, () =>
          dbEffect(() => Promise.reject(failed())),
        ),
    ],
    [
      'runEffect with the raw error',
      () => db().runEffect(BUSINESS, () => Effect.fail(failed())),
    ],
    [
      'runAsUserEffect with a defect',
      () =>
        db().runAsUserEffect(USER, () =>
          Effect.promise(() => Promise.reject(failed())),
        ),
    ],
    [
      'runGlobalEffect with a thrown error',
      () =>
        db().runGlobalEffect(() => {
          throw failed();
        }),
    ],
    [
      'PlatformDb.runEffect with a defect',
      () => platform().runEffect(() => Effect.die(failed())),
    ],
  ])('%s never exposes the query parameters', async (_case, effect) => {
    const { error, text } = await written(effect());

    expect(text).not.toContain(EMAIL);
    expect(error === driver || error.cause === driver).toBe(true);
  });
});
