import { describe, expect, it, beforeAll, afterAll } from 'bun:test';
import { spawn } from 'node:child_process';
import { createServer, type AddressInfo } from 'node:net';
import path from 'node:path';
import { SMTP_TEST_ENV, unusedPort, waitFor } from './testing/helpers';
import { startValkey, type TestValkey } from './testing/valkey-container';

const entry = path.resolve(import.meta.dirname, '../dist/main.js');

/** Arranca el proceso compilado y acumula su salida. */
function startProcess(env: Record<string, string>) {
  const child = spawn(process.execPath, ['--no-env-file', entry], {
    env: {
      PATH: process.env['PATH'],
      NODE_ENV: 'test',
      SMTP_HOST: SMTP_TEST_ENV.SMTP_HOST,
      SMTP_PORT: String(SMTP_TEST_ENV.SMTP_PORT),
      SMTP_SECURE: 'false',
      MAIL_FROM: SMTP_TEST_ENV.MAIL_FROM,
      ...env,
    },
  });
  let output = '';
  child.stdout.on('data', (chunk) => (output += String(chunk)));
  child.stderr.on('data', (chunk) => (output += String(chunk)));
  const exited = new Promise<number | null>((resolve) =>
    child.on('close', (code) => resolve(code)),
  );
  return { child, exited, output: () => output };
}

/** Cada línea es un log JSON: nada escribe texto suelto. */
function expectOnlyJsonLines(output: string): void {
  for (const line of output.trim().split('\n')) {
    expect(() => JSON.parse(line)).not.toThrow();
  }
}

it('exits with an error, without values, on an invalid environment', async () => {
  const { exited, output } = startProcess({
    VALKEY_URL: 'http://:hunter2@valkey',
  });
  await expect(exited).resolves.toBe(1);
  expect(output()).toContain('VALKEY_URL');
  expect(output()).not.toContain('hunter2');
  expectOnlyJsonLines(output());
});

it('exits with an error when the health port is taken', async () => {
  const blocker = createServer();
  const port = await new Promise<number>((resolve) => {
    blocker.listen(0, () => resolve((blocker.address() as AddressInfo).port));
  });
  try {
    const running = startProcess({
      VALKEY_URL: `redis://127.0.0.1:${await unusedPort()}`,
      HEALTH_PORT: String(port),
    });
    await expect(running.exited).resolves.toBe(1);
    expect(running.output()).toContain('Workers failed to start');
    expectOnlyJsonLines(running.output());
  } finally {
    blocker.close();
  }
});

// Windows no entrega SIGTERM: `kill` termina el proceso sin avisarle.
const describeSignals = process.platform === 'win32' ? describe.skip : describe;

describeSignals('SIGTERM on the compiled process', () => {
  let valkey: TestValkey;

  beforeAll(async () => {
    valkey = await startValkey();
  });
  afterAll(() => valkey?.stop());

  async function terminate(valkeyUrl: string, readyStatus: number) {
    const port = await unusedPort();
    const running = startProcess({
      VALKEY_URL: valkeyUrl,
      HEALTH_PORT: String(port),
    });
    try {
      await waitFor(async () => {
        const response = await fetch(`http://127.0.0.1:${port}/health`).catch(
          () => undefined,
        );
        return response?.status === readyStatus;
      });
      const startedAt = Date.now();
      running.child.kill('SIGTERM');
      await expect(running.exited).resolves.toBe(0);
      expect(Date.now() - startedAt).toBeLessThan(8_000);
      expect(running.output()).toContain('Shutdown complete');
      expectOnlyJsonLines(running.output());
    } finally {
      running.child.kill('SIGKILL');
    }
  }

  it('exits cleanly with Valkey up', async () => {
    await terminate(valkey.url, 200);
  });

  it('exits cleanly with Valkey down', async () => {
    await terminate(`redis://127.0.0.1:${await unusedPort()}`, 503);
  });
});
