import { describe, expect, it } from 'bun:test';
import { SYSTEM_PING_JOB, systemPingJobId } from '@app/types';
import { UnrecoverableError } from 'bullmq';
import { Effect } from 'effect';
import { processSystemPing, type SystemPingJob } from './system-ping.processor';

const run = (job: SystemPingJob) => Effect.runPromise(processSystemPing(job));

const data = {
  pingId: '5f0c1b6e-8f5a-4c8e-9d3a-2b7e4f1a9c10',
  sentAt: '2026-11-30T12:00:00.000Z',
};

describe('processSystemPing', () => {
  it('returns the same ping every time it runs', async () => {
    const job = { name: SYSTEM_PING_JOB, data };
    await expect(run(job)).resolves.toEqual(data);
    await expect(run(job)).resolves.toEqual(data);
  });

  it('drops fields that are not part of the contract', async () => {
    const result = await run({
      name: SYSTEM_PING_JOB,
      data: { ...data, extra: 'x' },
    });
    expect(result).toEqual(data);
  });

  it.each([
    ['an unknown job name', { name: 'other', data }],
    ['a missing payload', { name: SYSTEM_PING_JOB, data: undefined }],
    [
      'an invalid payload',
      { name: SYSTEM_PING_JOB, data: { ...data, pingId: 'secret-value' } },
    ],
  ])('fails without retries on %s', async (_case, job) => {
    const error = await run(job).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(UnrecoverableError);
    expect((error as Error).message).not.toContain('secret-value');
  });

  it('derives a deterministic job id', () => {
    expect(systemPingJobId(data.pingId)).toBe(`ping-${data.pingId}`);
  });
});
