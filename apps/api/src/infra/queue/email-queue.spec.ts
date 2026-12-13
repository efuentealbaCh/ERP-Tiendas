import { describe, expect, it } from 'bun:test';
import { EMAIL_JOB_OPTIONS } from '@app/types';
import { captureLogger } from '../../../test/support/capture-logger';
import { EmailQueue, type EmailJob } from './email-queue';

const job: EmailJob = {
  name: 'password-reset',
  jobId: 'email-password_reset-1',
  data: {
    to: 'persona@ejemplo.cl',
    name: 'Persona',
    link: 'https://erp.test/recuperar#token=secreto-del-enlace',
    expiresAt: '2026-12-01T00:00:00.000Z',
  },
};

function setup(
  options: { status?: string; add?: () => Promise<unknown> } = {},
) {
  const added: unknown[][] = [];
  const log = captureLogger();
  const queue = new EmailQueue(
    {
      add: (async (...args: unknown[]) => {
        added.push(args);
        await options.add?.();
      }) as never,
    },
    { status: options.status ?? 'ready' },
    log.logger,
    50,
  );
  return { added, log, queue };
}

const expectNoPersonalData = (output: string) => {
  expect(output).not.toContain('persona@ejemplo.cl');
  expect(output).not.toContain('secreto-del-enlace');
};

describe('EmailQueue', () => {
  it('adds the job with its id and the retry policy', async () => {
    const { queue, added } = setup();

    await expect(queue.send(job)).resolves.toBe('queued');

    expect(added).toEqual([
      [job.name, job.data, { ...EMAIL_JOB_OPTIONS, jobId: job.jobId }],
    ]);
  });

  it('does not even try without a connection, so nothing is sent later', async () => {
    const { queue, added, log } = setup({ status: 'reconnecting' });

    await expect(queue.send(job)).resolves.toBe('not_queued');

    expect(added).toEqual([]);
    expect(log.output()).toContain(job.jobId);
    expectNoPersonalData(log.output());
  });

  it.each<[string, () => Promise<unknown>]>([
    ['fails', () => Promise.reject(new Error('OOM command not allowed'))],
    ['never answers', () => new Promise(() => undefined)],
  ])('answers not_queued when Valkey %s', async (_case, add) => {
    const { queue, log } = setup({ add });

    await expect(queue.send(job)).resolves.toBe('not_queued');

    expect(log.entries()).toEqual([
      expect.objectContaining({ level: 'warn', jobId: job.jobId }),
    ]);
    expectNoPersonalData(log.output());
  });
});
