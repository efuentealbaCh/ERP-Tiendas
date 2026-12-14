import { describe, expect, it, beforeAll, afterAll } from 'bun:test';
import { randomUUID } from 'node:crypto';
import {
  SYSTEM_PING_JOB,
  SYSTEM_PING_JOB_OPTIONS,
  SYSTEM_PING_QUEUE,
  systemPingJobId,
  type SystemPingPayload,
  type SystemPingResult,
} from '@app/types';
import { Queue, QueueEvents } from 'bullmq';
import { createWorkers } from './app';
import { captureLogger, SMTP_TEST_ENV, waitFor } from './testing/helpers';
import { startValkey, type TestValkey } from './testing/valkey-container';
import { ValkeyConnections } from './valkey/connections';

describe('workers against a real Valkey', () => {
  const { logger, lines } = captureLogger();
  let valkey: TestValkey;
  let workers: ReturnType<typeof createWorkers>;
  let healthUrl: string;
  let producers: ValkeyConnections;
  let queue: Queue<SystemPingPayload, SystemPingResult>;
  let events: QueueEvents;

  beforeAll(async () => {
    valkey = await startValkey();
    workers = createWorkers({
      env: { ...SMTP_TEST_ENV, VALKEY_URL: valkey.url, HEALTH_PORT: 0 },
      logger,
    });
    const { healthPort } = await workers.start();
    healthUrl = `http://127.0.0.1:${healthPort}/health`;

    producers = new ValkeyConnections(valkey.url, logger);
    queue = new Queue(SYSTEM_PING_QUEUE, {
      connection: producers.create('queue'),
    });
    events = new QueueEvents(SYSTEM_PING_QUEUE, {
      connection: producers.create('events', { maxRetriesPerRequest: null }),
    });
    await events.waitUntilReady();
  });

  afterAll(async () => {
    await events?.close();
    await queue?.close();
    await producers?.close();
    await workers?.stop();
    await valkey?.stop();
  });

  const newPing = (): SystemPingPayload => ({
    pingId: randomUUID(),
    sentAt: new Date().toISOString(),
  });

  const enqueue = (payload: SystemPingPayload) =>
    queue.add(SYSTEM_PING_JOB, payload, {
      ...SYSTEM_PING_JOB_OPTIONS,
      jobId: systemPingJobId(payload.pingId),
    });

  const health = async () => {
    const response = await fetch(healthUrl, {
      signal: AbortSignal.timeout(5_000),
    });
    const body = (await response.json()) as {
      status: string;
      checks: { valkey: string; workers: string };
    };
    return { status: response.status, body };
  };

  it('reports healthy with Valkey up', async () => {
    await waitFor(async () => (await health()).status === 200);
    expect((await health()).body).toEqual({
      status: 'ok',
      checks: { valkey: 'up', workers: 'running' },
    });
  });

  it('processes an enqueued ping', async () => {
    const payload = newPing();
    const job = await enqueue(payload);

    await expect(job.waitUntilFinished(events, 15_000)).resolves.toEqual(
      payload,
    );
    await expect(job.getState()).resolves.toBe('completed');
    expect(job.opts).toMatchObject({
      attempts: 3,
      backoff: { type: 'exponential', delay: 1000 },
      removeOnFail: false,
    });
  });

  it('is safe to enqueue and process the same ping twice', async () => {
    const payload = newPing();
    const first = await enqueue(payload);
    const duplicate = await enqueue(payload);
    expect(duplicate.id).toBe(first.id);
    await first.waitUntilFinished(events, 15_000);

    // La misma entrega repetida, como tras un bloqueo perdido.
    await first.retry('completed');
    await waitFor(async () => {
      const job = await queue.getJob(first.id as string);
      return job?.attemptsStarted === 2 && (await job.isCompleted());
    });

    const job = await queue.getJob(first.id as string);
    expect(job?.returnvalue).toEqual(payload);
    const completed = await queue.getJobs(['completed']);
    expect(completed.filter(({ id }) => id === first.id)).toHaveLength(1);
  });

  it('keeps an invalid job in failed and never logs payloads', async () => {
    const job = await queue.add(
      SYSTEM_PING_JOB,
      { pingId: 'not-a-uuid-secret', sentAt: 'private-marker' },
      SYSTEM_PING_JOB_OPTIONS,
    );
    await expect(job.waitUntilFinished(events, 15_000)).rejects.toThrow(
      'Invalid system ping payload',
    );
    await expect(job.getState()).resolves.toBe('failed');
    await waitFor(() => lines.some((line) => line.includes('Job failed')));

    const output = lines.join('');
    expect(output).not.toContain('not-a-uuid-secret');
    expect(output).not.toContain('private-marker');
    expect(output).not.toContain('integration-test-only');
  });

  it('reports unhealthy while Valkey does not answer, and recovers', async () => {
    await valkey.pause(5_000);
    const startedAt = Date.now();
    const down = await health();
    expect(down.status).toBe(503);
    expect(down.body.checks.valkey).toBe('down');
    expect(Date.now() - startedAt).toBeLessThan(3_000);

    await waitFor(async () => (await health()).status === 200);
  });

  // Va al final: detiene el Valkey de este archivo.
  it('reports unhealthy with Valkey stopped and still shuts down', async () => {
    await events.close();
    await queue.close();
    await producers.close();
    await valkey.stop();

    await waitFor(async () => (await health()).status === 503);
    const startedAt = Date.now();
    expect((await health()).body.checks.valkey).toBe('down');
    expect(Date.now() - startedAt).toBeLessThan(3_000);

    const stoppingAt = Date.now();
    await workers.stop();
    expect(Date.now() - stoppingAt).toBeLessThan(6_000);
    await expect(fetch(healthUrl)).rejects.toThrow();
  });
});
