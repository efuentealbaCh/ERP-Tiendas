/**
 * El proceso real (`dist/main.js`): arranque, entorno y apagado con SIGTERM.
 * En Windows la señal se simula (ver `test/fixtures/signal-from-stdin.cjs`).
 */
import {
  PASSWORDS,
  pause,
  startPostgres,
  startValkey,
  unpause,
  type TestPostgres,
  type TestValkey,
} from '../test/support/containers';
import { freePort, runNode, type NodeProcess } from '../test/support/run-node';
import { waitFor } from '../test/support/wait-for';

const AUTH_ENV = {
  APP_URL: 'https://erp.test',
  JWT_ACCESS_SECRET: 'integration-secret-of-at-least-32-characters',
  // La api no consulta Garage al arrancar ni en su salud: basta con que estén.
  S3_ENDPOINT: 'http://127.0.0.1:1',
  S3_REGION: 'garage',
  S3_MEDIA_BUCKET: 'erp-media',
  S3_MEDIA_ACCESS_KEY_ID: 'GKintegration',
  S3_MEDIA_SECRET_ACCESS_KEY: 'integration-media-secret',
};

let postgres: TestPostgres;
let valkey: TestValkey;
const processes: NodeProcess[] = [];

beforeAll(async () => {
  [postgres, valkey] = await Promise.all([startPostgres(), startValkey()]);
});

afterEach(() => {
  processes.splice(0).forEach((child) => child.kill());
});

afterAll(async () => {
  await Promise.all([postgres?.container.stop(), valkey?.container.stop()]);
});

/** Arranca la api **sin** `DATABASE_URL_MIGRATIONS`: la credencial de `erp_owner`. */
async function startMain(valkeyUrl = valkey.url()) {
  const port = await freePort();
  const child = runNode('dist/main.js', {
    NODE_ENV: 'production',
    API_PORT: String(port),
    DATABASE_URL: postgres.url('erp_app'),
    DATABASE_URL_PLATFORM: postgres.url('erp_platform'),
    VALKEY_URL: valkeyUrl,
    ...AUTH_ENV,
  });
  processes.push(child);
  await child.logged('API listening');

  // Una IP distinta por consulta: la ruta admite 60 por minuto.
  let requests = 0;
  const status = async () => {
    requests += 1;
    const address = `10.2.${(requests >> 8) & 255}.${requests & 255}`;
    return (
      await fetch(`http://127.0.0.1:${port}/api/health`, {
        headers: { 'x-forwarded-for': address },
      })
    ).status;
  };
  const waitForStatus = (expected: number) =>
    waitFor(`health ${expected}`, async () =>
      (await status()) === expected ? true : undefined,
    );
  return { child, waitForStatus };
}

/** Envía SIGTERM y comprueba que termina bien y a tiempo, sin forzarlo. */
async function expectCleanExit(child: NodeProcess, withinMs: number) {
  const started = Date.now();
  child.sigterm();

  await expect(child.exited).resolves.toBe(0);
  expect(Date.now() - started).toBeLessThan(withinMs);
  expect(child.output()).toContain('"msg":"Shutdown complete"');
  expect(child.output()).not.toContain('Shutdown deadline exceeded');
}

function expectOnlyJsonWithoutSecrets(output: string) {
  for (const line of output.split('\n').filter(Boolean)) {
    expect(() => JSON.parse(line)).not.toThrow();
  }
  for (const password of [
    ...Object.values(PASSWORDS),
    AUTH_ENV.JWT_ACCESS_SECRET,
    AUTH_ENV.S3_MEDIA_SECRET_ACCESS_KEY,
  ]) {
    expect(output).not.toContain(password);
  }
}

describe('api process', () => {
  it('serves health without the owner credential and stops on SIGTERM', async () => {
    const { child, waitForStatus } = await startMain();
    await waitForStatus(200);

    await expectCleanExit(child, 3_000);
    expectOnlyJsonWithoutSecrets(child.output());
  });

  it('stops without hanging when Valkey was never reachable', async () => {
    const { child, waitForStatus } = await startMain(
      `redis://:${PASSWORDS.valkey}@127.0.0.1:1`,
    );
    await waitForStatus(503);

    await expectCleanExit(child, 3_000);
    expectOnlyJsonWithoutSecrets(child.output());
  });

  it('stops without hanging when Valkey is frozen', async () => {
    const { child, waitForStatus } = await startMain();
    await waitForStatus(200);

    pause(valkey.container);
    try {
      await expectCleanExit(child, 4_000);
    } finally {
      unpause(valkey.container);
    }
  });

  it('stops without hanging when Valkey goes down', async () => {
    const other = await startValkey();
    let stopped = false;
    try {
      const { child, waitForStatus } = await startMain(other.url());
      await waitForStatus(200);

      await other.container.stop();
      stopped = true;
      await waitForStatus(503);

      await expectCleanExit(child, 3_000);
      expectOnlyJsonWithoutSecrets(child.output());
    } finally {
      if (!stopped) await other.container.stop();
    }
  });

  it('refuses to start with the owner credential, without printing it', async () => {
    const child = runNode('dist/main.js', {
      NODE_ENV: 'production',
      DATABASE_URL: postgres.url('erp_owner'),
      DATABASE_URL_PLATFORM: postgres.url('erp_platform'),
      VALKEY_URL: valkey.url(),
      ...AUTH_ENV,
    });
    processes.push(child);

    await expect(child.exited).resolves.toBe(1);
    expect(child.output()).toContain('DATABASE_URL');
    expectOnlyJsonWithoutSecrets(child.output());
  });
});
