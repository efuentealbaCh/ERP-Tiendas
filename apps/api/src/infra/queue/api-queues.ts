/**
 * Las colas de la api y el worker de sus trabajos repetidos. La cola de correos y
 * la de horarios usan la conexión de la api; el worker necesita las suyas, sin
 * límite de reintentos.
 */
import { EMAIL_QUEUE } from '@app/types';
import { Queue, Worker } from 'bullmq';
import { Redis } from 'ioredis';
import type { Logger } from '../logger/logger';
import type { ValkeyClient } from '../valkey/valkey';
import { withDeadline } from '../with-deadline';
import { EmailQueue, type EmailSender } from './email-queue';
import {
  registerSchedules,
  SCHEDULE_QUEUE,
  scheduleProcessor,
  type ScheduleHandlers,
} from './schedule';

/** Plazo para encolar un correo antes de responder `not_queued`. */
const ENQUEUE_TIMEOUT_MS = 2_000;

/**
 * Conexiones del worker, incluidas las que BullMQ crea con `duplicate()`: hay que
 * conocerlas todas para poder cortarlas si Valkey no responde.
 */
function createWorkerConnections(url: string, logger: Logger) {
  const clients = new Set<Redis>();
  const track = (client: Redis): Redis => {
    // Sin este oyente ioredis escribe con `console.error`. La caída ya la
    // registra la conexión principal de la api.
    client.on('error', (err) => {
      logger.debug({ err }, 'Scheduler connection error');
    });
    const duplicate = client.duplicate.bind(client);
    client.duplicate = (override) => track(duplicate(override));
    clients.add(client);
    return client;
  };
  return {
    main: track(
      new Redis(url, {
        connectionName: 'erp-api-schedule',
        maxRetriesPerRequest: null,
        disconnectTimeout: 500,
        retryStrategy: (attempt) => Math.min(attempt * 200, 2_000),
      }),
    ),
    disconnectAll: () => {
      for (const client of clients) client.disconnect();
    },
  };
}

export interface ApiQueues {
  readonly emails: EmailSender;
  /** Empieza a consumir los trabajos repetidos. */
  startSchedules(handlers: ScheduleHandlers): void;
  /** Cierra todo en tiempo acotado, aunque Valkey no responda. */
  close(timeoutMs: number): Promise<void>;
}

export function createApiQueues(
  client: ValkeyClient,
  url: string,
  logger: Logger,
): ApiQueues {
  const newQueue = (name: string) => {
    const queue = new Queue(name, { connection: client });
    // Sin oyente, un error de la cola derribaría el proceso.
    queue.on('error', (err) => {
      logger.debug({ err, queue: name }, 'Queue error');
    });
    return queue;
  };
  const emailQueue = newQueue(EMAIL_QUEUE);
  const scheduleQueue = newQueue(SCHEDULE_QUEUE);
  let consumer:
    | {
        worker: Worker;
        connections: ReturnType<typeof createWorkerConnections>;
      }
    | undefined;
  const register = () => void registerSchedules(scheduleQueue, logger);

  /** Un cierre que no termina a tiempo se registra y no frena a los demás. */
  const bounded = async (
    closing: Promise<unknown>,
    timeoutMs: number,
    what: string,
  ) => {
    try {
      await withDeadline(closing, timeoutMs, what);
    } catch (err) {
      logger.warn({ err }, 'A queue resource did not close cleanly');
    }
  };

  return {
    emails: new EmailQueue(emailQueue, client, logger, ENQUEUE_TIMEOUT_MS),

    startSchedules(handlers) {
      const connections = createWorkerConnections(url, logger);
      const worker = new Worker(SCHEDULE_QUEUE, scheduleProcessor(handlers), {
        connection: connections.main,
      });
      worker.on('failed', (job, err) => {
        logger.error(
          { err, queue: SCHEDULE_QUEUE, jobName: job?.name },
          'Scheduled job failed',
        );
      });
      worker.on('error', (err) => {
        logger.debug({ err, queue: SCHEDULE_QUEUE }, 'Worker error');
      });
      consumer = { worker, connections };
      client.on('ready', register);
      if (client.status === 'ready') register();
    },

    async close(timeoutMs) {
      client.off('ready', register);
      // Se mira antes de empezar a cerrar: la conexión se cierra en paralelo.
      const connected = client.status === 'ready';
      const closings: Promise<unknown>[] = [];
      if (consumer) {
        const { worker, connections } = consumer;
        closings.push(
          bounded(
            // Sin conexión no hay trabajo que terminar y `close()` no volvería.
            worker.close(connections.main.status !== 'ready'),
            timeoutMs,
            'Closing the scheduler',
          ).finally(connections.disconnectAll),
        );
      }
      // Comparten la conexión de la api: aquí solo se sueltan sus oyentes. Si no
      // llegó a conectar, `close()` esperaría a Valkey.
      if (connected) {
        closings.push(
          bounded(
            Promise.all([emailQueue.close(), scheduleQueue.close()]),
            timeoutMs,
            'Closing the queues',
          ),
        );
      }
      await Promise.all(closings);
    },
  };
}
