import { describe, expect, it, beforeAll, afterAll, spyOn } from 'bun:test';
import { Queue } from 'bullmq';
import { createWorkers } from '../app';
import { createWorker } from '../jobs/create-worker';
import {
  captureLogger,
  SMTP_TEST_ENV,
  unusedPort,
  waitFor,
} from '../testing/helpers';
import { startValkey, type TestValkey } from '../testing/valkey-container';
import { ValkeyConnections } from '../valkey/connections';
import { closeWorker } from './close-worker';

const { logger } = captureLogger();

/** Un worker con un trabajo en curso que la prueba termina cuando quiere. */
async function startSlowJob(url: string, name: string) {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  let started = false;

  const connections = new ValkeyConnections(url, logger);
  const worker = createWorker(
    name,
    async () => {
      started = true;
      await gate;
    },
    connections.create(name, { maxRetriesPerRequest: null }),
    logger,
  );
  const producers = new ValkeyConnections(url, logger);
  const queue = new Queue(name, { connection: producers.create('queue') });
  const job = await queue.add('slow', {}, { jobId: 'slow-1' });
  await waitFor(() => started);

  const closeProducers = async () => {
    await queue.close();
    await producers.close();
  };

  return { worker, connections, closeProducers, job, release };
}

describe('graceful shutdown with Valkey up', () => {
  let valkey: TestValkey;

  beforeAll(async () => {
    valkey = await startValkey();
  });
  afterAll(() => valkey?.stop());

  it('lets the in-flight job finish before closing', async () => {
    const slow = await startSlowJob(valkey.url, 'drain-test');
    let closed = false;
    const closing = closeWorker(
      slow.worker,
      slow.connections,
      { drainMs: 10_000, offlineMs: 500 },
      logger,
    ).finally(() => (closed = true));

    await new Promise((resolve) => setTimeout(resolve, 700));
    expect(closed).toBe(false);
    slow.release();

    await expect(closing).resolves.toBe(true);
    await expect(slow.job.getState()).resolves.toBe('completed');

    await slow.connections.close();
    await slow.closeProducers();
  });

  it('gives up on a job that outlasts the drain time', async () => {
    const slow = await startSlowJob(valkey.url, 'timeout-test');
    const startedAt = Date.now();

    await expect(
      closeWorker(
        slow.worker,
        slow.connections,
        { drainMs: 500, offlineMs: 500 },
        logger,
      ),
    ).resolves.toBe(false);
    expect(Date.now() - startedAt).toBeLessThan(3_000);
    // Sigue sin confirmar: BullMQ lo entregará de nuevo al vencer su bloqueo.
    await expect(slow.job.getState()).resolves.toBe('active');

    slow.release();
    await slow.connections.close();
    await slow.closeProducers();
  });
});

describe('shutdown with Valkey down', () => {
  it('does not hang when Valkey goes away with a job in flight', async () => {
    const valkey = await startValkey();
    const slow = await startSlowJob(valkey.url, 'outage-test');
    const disconnectAll = spyOn(slow.connections, 'disconnectAll');
    // La conexión que BullMQ duplica también debe estar bajo control: si una
    // versión nueva dejara de usar `duplicate()`, el apagado no podría cortarla.
    expect(slow.connections.names()).toEqual([
      'outage-test',
      'outage-test:duplicate',
    ]);
    await slow.closeProducers();
    await valkey.stop();
    await waitFor(() => !slow.connections.allReady());
    slow.release();

    const startedAt = Date.now();
    await closeWorker(
      slow.worker,
      slow.connections,
      { drainMs: 60_000, offlineMs: 1_000 },
      logger,
    );
    await slow.connections.close();
    expect(Date.now() - startedAt).toBeLessThan(4_000);
    expect(disconnectAll).toHaveBeenCalled();
  });

  it('starts, reports unhealthy and stops if Valkey never answers', async () => {
    const workers = createWorkers({
      env: {
        ...SMTP_TEST_ENV,
        VALKEY_URL: `redis://127.0.0.1:${await unusedPort()}`,
        HEALTH_PORT: 0,
      },
      logger,
    });
    const { healthPort } = await workers.start();

    const response = await fetch(`http://127.0.0.1:${healthPort}/health`, {
      signal: AbortSignal.timeout(5_000),
    });
    expect(response.status).toBe(503);

    const startedAt = Date.now();
    await workers.stop();
    expect(Date.now() - startedAt).toBeLessThan(6_000);
  });
});
