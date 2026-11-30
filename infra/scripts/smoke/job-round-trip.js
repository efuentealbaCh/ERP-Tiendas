/* eslint-disable @typescript-eslint/no-require-imports, no-console -- run with
   `node -e` inside a container: CommonJS, and the console is its interface. */
// Enqueues one system ping and waits until the running workers complete it.
// smoke.sh runs it with `node -e` inside the workers container, which has the
// queue libraries and VALKEY_URL. The ping has no side effects, and the job is
// removed afterwards, whatever happens.
const { randomUUID } = require('node:crypto');
const { Queue } = require('bullmq');
const { Redis } = require('ioredis');
const {
  SYSTEM_PING_JOB,
  SYSTEM_PING_JOB_OPTIONS,
  SYSTEM_PING_QUEUE,
  systemPingJobId,
} = require('@app/types');

const timeoutMs = Number(process.env.SMOKE_JOB_TIMEOUT_MS || 20000);

// Last resort: with Valkey unreachable some calls never settle.
setTimeout(() => {
  console.error('timed out talking to Valkey');
  process.exit(1);
}, timeoutMs + 10000).unref();

async function main() {
  const connection = new Redis(process.env.VALKEY_URL, {
    maxRetriesPerRequest: 1,
  });
  connection.on('error', () => {});
  const queue = new Queue(SYSTEM_PING_QUEUE, { connection });
  queue.on('error', () => {});

  const pingId = randomUUID();
  const jobId = systemPingJobId(pingId);
  let added = false;
  try {
    await queue.add(
      SYSTEM_PING_JOB,
      { pingId, sentAt: new Date().toISOString() },
      // One attempt: a failure must show up now, not after the retries.
      { ...SYSTEM_PING_JOB_OPTIONS, attempts: 1, jobId },
    );
    added = true;

    const deadline = Date.now() + timeoutMs;
    let state = await queue.getJobState(jobId);
    while (state !== 'completed' && state !== 'failed') {
      if (Date.now() > deadline) {
        throw new Error(
          `the job was still "${state}" after ${timeoutMs} ms: is a worker consuming the queue?`,
        );
      }
      await new Promise((resolve) => setTimeout(resolve, 200));
      state = await queue.getJobState(jobId);
    }
    if (state === 'failed') throw new Error('the worker marked the job failed');

    const job = await queue.getJob(jobId);
    if (job?.returnvalue?.pingId !== pingId) {
      throw new Error('the job result does not match what was sent');
    }
  } finally {
    if (added) {
      const removed = await queue.remove(jobId).catch(() => 0);
      if (removed !== 1) {
        console.error(
          `could not remove job ${jobId} from ${SYSTEM_PING_QUEUE}`,
        );
        process.exitCode = 1;
      }
    }
    await queue.close();
    connection.disconnect();
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
