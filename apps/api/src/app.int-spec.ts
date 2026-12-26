import { describe, expect, it, beforeAll, afterAll, afterEach } from 'bun:test';
import { captureLogger } from '../test/support/capture-logger';
import {
  PASSWORDS,
  pause,
  startPostgres,
  startValkey,
  unpause,
  type TestPostgres,
  type TestValkey,
} from '../test/support/containers';
import { UNREACHABLE_MEDIA_ENV } from '../test/support/media-env';
import { waitFor } from '../test/support/wait-for';
import { createApi, type Api } from './app';

const HEALTH_TIMEOUT_MS = 1_000;
const UNAVAILABLE = {
  statusCode: 503,
  code: 'SERVICE_UNAVAILABLE',
  message: 'El servicio no está disponible. Intenta de nuevo en unos minutos.',
};

let postgres: TestPostgres;
let valkey: TestValkey;
const running: Api[] = [];

beforeAll(async () => {
  [postgres, valkey] = await Promise.all([startPostgres(), startValkey()]);
});

afterEach(async () => {
  await Promise.all(running.splice(0).map((api) => api.close()));
});

afterAll(async () => {
  await Promise.all([postgres?.container.stop(), valkey?.container.stop()]);
});

let requests = 0;
const nextAddress = () => {
  requests += 1;
  return `10.1.${(requests >> 8) & 255}.${requests & 255}`;
};

async function startApi(urls: { database?: string; valkey?: string } = {}) {
  const log = captureLogger();
  const api = await createApi({
    env: {
      DATABASE_URL: urls.database ?? postgres.url('erp_app'),
      DATABASE_URL_PLATFORM: postgres.url('erp_platform'),
      VALKEY_URL: urls.valkey ?? valkey.url(),
      APP_URL: 'https://erp.test',
      NODE_ENV: 'test',
      BETTER_AUTH_SECRET: 'integration-secret-of-at-least-32-characters',
      ...UNREACHABLE_MEDIA_ENV,
    },
    logger: log.logger,
    timeouts: { healthMs: HEALTH_TIMEOUT_MS },
  });
  running.push(api);
  const { port } = await api.listen(0, '127.0.0.1');

  const health = async () => {
    const started = Date.now();
    const response = await fetch(`http://127.0.0.1:${port}/api/health`, {
      // Las esperas consultan muchas veces seguidas: sin esto toparían el
      // límite de 60 por minuto.
      headers: { 'x-forwarded-for': nextAddress() },
      signal: AbortSignal.timeout(10_000),
    });
    return {
      status: response.status,
      body: (await response.json()) as unknown,
      ms: Date.now() - started,
    };
  };
  const waitForStatus = (status: number) =>
    waitFor(`health ${status}`, async () => {
      const result = await health();
      return result.status === status ? result : undefined;
    });

  return { api, log, health, waitForStatus };
}

/** Cuánto tarda `close()`. */
async function timeClose(api: Api): Promise<number> {
  const started = Date.now();
  await api.close();
  return Date.now() - started;
}

function released(log: ReturnType<typeof captureLogger>) {
  return log
    .entries()
    .filter((entry) => entry.msg === 'Resource released')
    .map((entry) => entry.resource);
}

describe('api with PostgreSQL and Valkey up', () => {
  it('answers 200 on /api/health', async () => {
    const { waitForStatus } = await startApi();

    await expect(waitForStatus(200)).resolves.toMatchObject({
      body: { status: 'ok' },
    });
  });

  it('releases in reverse order and leaves no connection behind', async () => {
    const { api, log, waitForStatus } = await startApi();
    await waitForStatus(200);

    const roles = () =>
      postgres.as('postgres', async (client) => {
        const { rows } = await client.query<{ usename: string }>(
          "SELECT usename FROM pg_stat_activity WHERE application_name = 'erp-api'",
        );
        return rows.map((row) => row.usename);
      });
    expect(await roles()).toEqual(['erp_app']);
    expect(await valkey.cli('CLIENT', 'LIST')).toContain('name=erp-api');

    await Promise.all([api.close(), api.close()]);

    expect(released(log)).toEqual([
      'http',
      'valkey',
      'postgres',
      'media-storage',
    ]);
    await waitFor('PostgreSQL to drop the connection', async () =>
      (await roles()).length === 0 ? true : undefined,
    );
    expect(await valkey.cli('CLIENT', 'LIST')).not.toContain('name=erp-api');
  });
});

describe.each([
  { name: 'PostgreSQL', container: () => postgres.container },
  { name: 'Valkey', container: () => valkey.container },
])('api while $name is frozen', ({ container }) => {
  let paused = false;
  const freeze = () => {
    pause(container());
    paused = true;
  };
  const thaw = () => {
    if (paused) unpause(container());
    paused = false;
  };
  afterEach(thaw);

  it('answers 503 within the timeout and recovers', async () => {
    const { health, waitForStatus } = await startApi();
    await waitForStatus(200);

    freeze();
    // Dos veces: la segunda ya no tiene la conexión que usó la primera.
    for (let attempt = 0; attempt < 2; attempt++) {
      const result = await health();
      expect(result.status).toBe(503);
      expect(result.body).toEqual(UNAVAILABLE);
      expect(result.ms).toBeLessThan(HEALTH_TIMEOUT_MS + 1_500);
    }

    thaw();
    await waitForStatus(200);
  });

  it('shuts down without hanging', async () => {
    const { api, log, waitForStatus } = await startApi();
    await waitForStatus(200);
    freeze();

    expect(await timeClose(api)).toBeLessThan(4_000);

    // Un cierre que agota su plazo queda registrado y no frena a los demás.
    const finished = log
      .entries()
      .filter((entry) => entry.resource !== undefined)
      .map((entry) => entry.resource);
    expect(finished).toEqual(['http', 'valkey', 'postgres', 'media-storage']);
  });
});

describe('api with wrong credentials', () => {
  it.each([
    ['PostgreSQL', () => ({ database: postgres.url('erp_app', 'bad-pw-77') })],
    ['Valkey', () => ({ valkey: valkey.url('bad-pw-77') })],
  ])('answers 503 for %s without leaking any password', async (_name, urls) => {
    const { log, health } = await startApi(urls());
    await waitFor('the failure to be logged', async () => {
      const result = await health();
      expect(result.status).toBe(503);
      expect(result.body).toEqual(UNAVAILABLE);
      return /password|WRONGPASS/i.test(log.output()) ? true : undefined;
    });

    expect(log.output()).not.toContain('bad-pw-77');
    for (const password of Object.values(PASSWORDS)) {
      expect(log.output()).not.toContain(password);
    }
  });
});

describe('api when a dependency is down', () => {
  it('starts and answers 503 if neither was ever reachable', async () => {
    const { api, health } = await startApi({
      database: `postgresql://erp_app:x@127.0.0.1:1/erp`,
      valkey: 'redis://:x@127.0.0.1:1',
    });

    await expect(health()).resolves.toMatchObject({
      status: 503,
      body: UNAVAILABLE,
    });
    expect(await timeClose(api)).toBeLessThan(2_000);
  });

  it('answers 503 and shuts down fast after Valkey stops', async () => {
    const other = await startValkey();
    let stopped = false;
    try {
      const { api, health, waitForStatus } = await startApi({
        valkey: other.url(),
      });
      await waitForStatus(200);

      await other.container.stop();
      stopped = true;

      await waitForStatus(503);
      await expect(health()).resolves.toMatchObject({ body: UNAVAILABLE });
      expect(await timeClose(api)).toBeLessThan(2_000);
    } finally {
      if (!stopped) await other.container.stop();
    }
  });

  it('answers 503 after PostgreSQL stops', async () => {
    const other = await startPostgres();
    let stopped = false;
    try {
      const { api, waitForStatus } = await startApi({
        database: other.url('erp_app'),
      });
      await waitForStatus(200);

      await other.container.stop();
      stopped = true;

      await expect(waitForStatus(503)).resolves.toMatchObject({
        body: UNAVAILABLE,
      });
      expect(await timeClose(api)).toBeLessThan(4_000);
    } finally {
      if (!stopped) await other.container.stop();
    }
  });
});
