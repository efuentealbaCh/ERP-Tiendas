import { expect, it, beforeAll, afterAll } from 'bun:test';
/**
 * La limpieza diaria (cola `schedule`, consumida por la api) contra PostgreSQL y
 * Valkey reales.
 */
import { randomBytes } from 'node:crypto';
import { Queue, QueueEvents } from 'bullmq';
import { Redis } from 'ioredis';
import { BusinessApi } from '../../../test/support/business-api';
import { waitFor } from '../../../test/support/wait-for';

let api: BusinessApi;
let connection: Redis;
let queue: Queue;
let events: QueueEvents;
let eventsConnection: Redis;

beforeAll(async () => {
  api = await BusinessApi.start();
  connection = new Redis(api.valkey.url(), { maxRetriesPerRequest: null });
  queue = new Queue('schedule', { connection });
  eventsConnection = connection.duplicate();
  events = new QueueEvents('schedule', { connection: eventsConnection });
  await events.waitUntilReady();
});

afterAll(async () => {
  await events?.close();
  await queue?.close();
  eventsConnection?.disconnect();
  connection?.disconnect();
  await api?.stop();
});

it('schedules the cleanup every day at 04:00 in Chile, only once', async () => {
  const schedulers = await waitFor('the scheduler', async () => {
    const found = await queue.getJobSchedulers();
    return found.length > 0 ? found : undefined;
  });

  expect(schedulers).toEqual([
    expect.objectContaining({
      key: 'session-cleanup',
      pattern: '0 0 4 * * *',
      tz: 'America/Santiago',
    }),
  ]);
});

it('removes old sessions, expired links and expired verifications, and can run twice', async () => {
  const user = await api.createUser();
  const session = async (changes: string) => {
    const [row] = await api.sql<{ id: string }>(
      `INSERT INTO sessions (user_id, token, expires_at)
       VALUES ($1, $2, now() + interval '1 day')
       RETURNING id`,
      [user.id, randomBytes(24).toString('base64url')],
    );
    await api.sql(`UPDATE sessions SET ${changes} WHERE id = $1`, [row!.id]);
    return row!.id;
  };
  const kept = [
    await session('last_used_at = now()'),
    await session(`expires_at = now() - interval '29 days'`),
    await session(`revoked_at = now() - interval '29 days'`),
  ];
  await session(`expires_at = now() - interval '31 days'`);
  await session(`revoked_at = now() - interval '31 days'`);
  const link = async (expires: string, used = 'NULL') => {
    const [row] = await api.sql<{ id: string }>(
      `INSERT INTO one_time_tokens
         (user_id, purpose, token_hash, expires_at, used_at)
       VALUES ($1, 'password_reset', $2, now() + interval '${expires}', ${used})
       RETURNING id`,
      [user.id, randomBytes(32)],
    );
    return row!.id;
  };
  const keptLinks = [await link('1 hour'), await link('1 hour', 'now()')];
  await link('-1 second');

  const verification = async (expires: string) => {
    const [row] = await api.sql<{ id: string }>(
      `INSERT INTO verifications (identifier, value, expires_at)
       VALUES ($1, 'v', now() + interval '${expires}')
       RETURNING id`,
      [`test:${user.id}`],
    );
    return row!.id;
  };
  const keptVerifications = [await verification('1 hour')];
  await verification('-1 second');

  const run = async () => {
    const job = await queue.add('session-cleanup', {});
    await job.waitUntilFinished(events, 20_000);
  };
  await run();
  await run();

  const ids = async (table: string) =>
    (
      await api.sql<{ id: string }>(
        `SELECT id FROM ${table} WHERE user_id = $1 ORDER BY id`,
        [user.id],
      )
    ).map((row) => row.id);
  expect(await ids('sessions')).toEqual(kept);
  expect(await ids('one_time_tokens')).toEqual(keptLinks);
  const verIds = (
    await api.sql<{ id: string }>(
      `SELECT id FROM verifications WHERE identifier = $1 ORDER BY id`,
      [`test:${user.id}`],
    )
  ).map((row) => row.id);
  expect(verIds).toEqual(keptVerifications);
});

it('keeps a job of an unknown name as failed', async () => {
  const job = await queue.add('otro-trabajo', {});

  await expect(job.waitUntilFinished(events, 20_000)).rejects.toThrow(
    'Unknown job',
  );
});
