import { Worker, type Processor } from 'bullmq';
import type { Redis } from 'ioredis';
import type { Logger } from '../logging/logger';

/**
 * Crea un worker de BullMQ con el registro común de resultados. Se registran
 * identificadores y errores, nunca el payload ni el resultado del trabajo.
 */
export function createWorker<Data, Result>(
  queue: string,
  processor: Processor<Data, Result>,
  connection: Redis,
  logger: Logger,
): Worker<Data, Result> {
  const worker = new Worker<Data, Result>(queue, processor, { connection });

  worker.on('completed', (job) => {
    logger.info({ queue, jobId: job.id, jobName: job.name }, 'Job completed');
  });
  worker.on('failed', (job, error) => {
    logger.error(
      {
        err: error,
        queue,
        jobId: job?.id,
        jobName: job?.name,
        attemptsMade: job?.attemptsMade,
      },
      'Job failed',
    );
  });
  // Sin este oyente, un error del worker detendría el proceso. Con Valkey caído
  // se repite en cada reintento y la conexión ya lo registra: aquí va en debug.
  worker.on('error', (error) => {
    logger.debug({ err: error, queue }, 'Worker error');
  });

  return worker;
}
