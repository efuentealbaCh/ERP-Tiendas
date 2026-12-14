import { expect, it, beforeAll, afterAll } from 'bun:test';
/**
 * La cola `email` de punta a punta: Valkey y un servidor SMTP real (Mailpit).
 */
import { randomUUID } from 'node:crypto';
import { EMAIL_JOB_OPTIONS, EMAIL_QUEUE } from '@app/types';
import { Queue, QueueEvents } from 'bullmq';
import {
  GenericContainer,
  Wait,
  type StartedTestContainer,
} from 'testcontainers';
import { createWorkers } from '../app';
import { captureLogger, unusedPort, waitFor } from '../testing/helpers';
import { MAILPIT_IMAGE } from '../testing/images';
import { startValkey, type TestValkey } from '../testing/valkey-container';
import { ValkeyConnections } from '../valkey/connections';

interface MailpitMessage {
  ID: string;
  MessageID: string;
  Subject: string;
  From: { Name: string; Address: string };
  To: { Address: string }[];
}

let valkey: TestValkey;
let mailpit: StartedTestContainer;
let api: string;
let producers: ValkeyConnections;
let queue: Queue;
let events: QueueEvents;
const running: ReturnType<typeof createWorkers>[] = [];
const log = captureLogger();

async function startWorkers(smtpPort: number, host: string) {
  const workers = createWorkers({
    env: {
      VALKEY_URL: valkey.url,
      HEALTH_PORT: 0,
      SMTP_HOST: host,
      SMTP_PORT: smtpPort,
      SMTP_SECURE: false,
      MAIL_FROM: 'ERP-Tiendas <no-responder@example.com>',
    },
    logger: log.logger,
  });
  running.push(workers);
  await workers.start();
  return workers;
}

beforeAll(async () => {
  [valkey, mailpit] = await Promise.all([
    startValkey(),
    new GenericContainer(MAILPIT_IMAGE)
      .withExposedPorts(1025, 8025)
      .withWaitStrategy(Wait.forHttp('/readyz', 8025))
      .start(),
  ]);
  const host =
    mailpit.getHost() === 'localhost' ? '127.0.0.1' : mailpit.getHost();
  api = `http://${host}:${mailpit.getMappedPort(8025)}/api/v1`;
  producers = new ValkeyConnections(valkey.url, log.logger);
  queue = new Queue(EMAIL_QUEUE, { connection: producers.create('queue') });
  events = new QueueEvents(EMAIL_QUEUE, {
    connection: producers.create('events', { maxRetriesPerRequest: null }),
  });
  await events.waitUntilReady();
  await startWorkers(mailpit.getMappedPort(1025), host);
});

afterAll(async () => {
  await events?.close();
  await queue?.close();
  await producers?.close();
  await Promise.all(running.map((workers) => workers.stop()));
  await Promise.all([valkey?.stop(), mailpit?.stop()]);
});

async function messagesTo(address: string): Promise<MailpitMessage[]> {
  const response = await fetch(
    `${api}/search?query=${encodeURIComponent(`to:${address}`)}`,
  );
  return ((await response.json()) as { messages: MailpitMessage[] }).messages;
}

const enqueue = (to: string, extra: object = {}) => {
  const jobId = `email-invitation-${randomUUID()}-1`;
  return queue.add(
    'invitation',
    {
      to,
      link: 'https://erp.test/invitacion#token=secreto-del-enlace',
      expiresAt: '2026-12-01T21:30:00.000Z',
      businessName: 'Peluquería Ñandú',
      inviterName: 'Plataforma',
      roles: ['owner'],
      ...extra,
    },
    { ...EMAIL_JOB_OPTIONS, jobId },
  );
};

const expectNothingPersonal = (text: string, address: string) => {
  expect(text).not.toContain(address);
  expect(text).not.toContain('secreto-del-enlace');
};

it('delivers the email with its HTML and text versions', async () => {
  const to = 'entrega@ejemplo.cl';
  const job = await enqueue(to);

  await job.waitUntilFinished(events, 20_000);

  const [message, extra] = await messagesTo(to);
  expect(extra).toBeUndefined();
  expect(message).toMatchObject({
    Subject: 'Te invitaron a Peluquería Ñandú',
    From: { Name: 'ERP-Tiendas', Address: 'no-responder@example.com' },
    To: [{ Address: to }],
    MessageID: `${job.id}@example.com`,
  });
  const full = (await (
    await fetch(`${api}/message/${message!.ID}`)
  ).json()) as { Text: string; HTML: string };
  expect(full.Text).toContain('#token=secreto-del-enlace');
  expect(full.HTML).toContain('#token=secreto-del-enlace');
  await waitFor(() => log.lines.some((line) => line.includes(job.id!)));
  expectNothingPersonal(log.lines.join(''), to);
});

it('is safe to process the same job twice', async () => {
  const to = 'repetido@ejemplo.cl';
  const job = await enqueue(to);
  await job.waitUntilFinished(events, 20_000);

  // La misma entrega repetida, como tras un bloqueo perdido.
  await job.retry('completed');
  await waitFor(async () => {
    const current = await queue.getJob(job.id!);
    return current?.attemptsStarted === 2 && (await current.isCompleted());
  });

  // A lo más llega el mismo correo dos veces: mismo id, mismo contenido.
  const messages = await messagesTo(to);
  expect(messages).toHaveLength(2);
  expect(new Set(messages.map((m) => m.MessageID)).size).toBe(1);
  const bodies = await Promise.all(
    messages.map(async ({ ID }) => {
      const response = await fetch(`${api}/message/${ID}`);
      const { Text, HTML } = (await response.json()) as Record<string, string>;
      return { Text, HTML };
    }),
  );
  expect(bodies[0]).toEqual(bodies[1]);
});

it('keeps an invalid job in failed without logging its data', async () => {
  const to = 'invalido@ejemplo.cl';
  const job = await enqueue(to, { roles: ['admin'] });

  await expect(job.waitUntilFinished(events, 20_000)).rejects.toThrow(
    'Invalid email job',
  );

  await expect(job.getState()).resolves.toBe('failed');
  expect(await messagesTo(to)).toEqual([]);
  expectNothingPersonal(log.lines.join(''), to);
});

// Va al final: detiene el worker que entrega.
it('retries when the SMTP server fails, without keeping what it said', async () => {
  await Promise.all(running.splice(0).map((workers) => workers.stop()));
  await startWorkers(await unusedPort(), '127.0.0.1');
  const to = 'sin-servidor@ejemplo.cl';
  const job = await enqueue(to);

  await waitFor(async () => {
    const current = await queue.getJob(job.id!);
    return (current?.attemptsMade ?? 0) >= 1;
  });

  const current = (await queue.getJob(job.id!))!;
  expect(current.failedReason).toMatch(/^SMTP delivery failed \(/);
  expect(await current.getState()).toBe('delayed');
  expectNothingPersonal(JSON.stringify(current.stacktrace), to);
  await waitFor(() => log.lines.some((line) => line.includes('Job failed')));
  expectNothingPersonal(log.lines.join(''), to);
});
