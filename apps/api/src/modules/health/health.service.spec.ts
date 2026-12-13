import { describe, expect, it, afterEach } from 'bun:test';
import { createServer, type Server } from 'node:http';
import { Effect } from 'effect';
import { captureLogger } from '../../../test/support/capture-logger';
import { fakeAccess } from '../../../test/support/fake-access';
import { createExpressApp } from '../../http/express-app';
import { closeHttpServer, listen } from '../../http/http-server';
import { healthRoutes } from './health.controller';
import { makeHealthService, type HealthProbe } from './health.service';

const up = (name: string): HealthProbe => ({
  name,
  check: () => Promise.resolve(),
});
const down = (name: string): HealthProbe => ({
  name,
  check: () => Promise.reject(new Error(`${name} refused the connection`)),
});
const hung = (name: string): HealthProbe => ({
  name,
  check: () => new Promise(() => undefined),
});
const throwing = (name: string): HealthProbe => ({
  name,
  check: () => {
    throw new Error('thrown before returning a promise');
  },
});

function check(probes: HealthProbe[], log = captureLogger()) {
  const service = makeHealthService(probes, 100, log.logger);
  return Effect.runPromise(service.isHealthy());
}

describe('HealthService', () => {
  it('is healthy when every dependency replies', async () => {
    await expect(check([up('postgres'), up('valkey')])).resolves.toBe(true);
  });

  it.each([
    ['rejects', down],
    ['never replies', hung],
    ['throws', throwing],
  ])('is unhealthy when a dependency %s', async (_case, probe) => {
    const log = captureLogger();

    await expect(check([up('postgres'), probe('valkey')], log)).resolves.toBe(
      false,
    );
    expect(log.entries()).toEqual([
      expect.objectContaining({ level: 'warn', dependency: 'valkey' }),
    ]);
  });

  it('warns at most once a minute for each dependency', async () => {
    const log = captureLogger();
    let now = 5_000;
    const service = makeHealthService(
      [down('postgres'), down('valkey')],
      100,
      log.logger,
      () => now,
    );
    const warned = () => log.entries().map((entry) => entry.dependency);

    await Effect.runPromise(service.isHealthy());
    now += 59_999;
    await expect(Effect.runPromise(service.isHealthy())).resolves.toBe(false);
    expect(warned()).toEqual(['postgres', 'valkey']);

    now += 1;
    await Effect.runPromise(service.isHealthy());
    expect(warned()).toHaveLength(4);
  });

  it('runs the checks at the same time', async () => {
    const started = Date.now();
    await check([hung('a'), hung('b'), hung('c')]);
    expect(Date.now() - started).toBeLessThan(290);
  });
});

describe('GET /api/health', () => {
  let server: Server;
  afterEach(() => closeHttpServer(server, 100));

  async function request(probes: HealthProbe[]) {
    const { logger } = captureLogger();
    const routes = healthRoutes(makeHealthService(probes, 100, logger));
    server = createServer(createExpressApp(routes, logger, fakeAccess()));
    const { port } = await listen(server, 0, '127.0.0.1');
    return fetch(`http://127.0.0.1:${port}/api/health`);
  }

  it('answers 200', async () => {
    const response = await request([up('postgres'), up('valkey')]);

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({ status: 'ok' });
  });

  it('answers 503 without saying what failed or why', async () => {
    const response = await request([down('postgres'), up('valkey')]);

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({
      statusCode: 503,
      code: 'SERVICE_UNAVAILABLE',
      message:
        'El servicio no está disponible. Intenta de nuevo en unos minutos.',
    });
  });
});
