/**
 * Los trabajos repetidos de la api (cola `schedule`). Los consume la propia api
 * porque usan sus servicios. El horario se registra cada vez que la conexión
 * queda lista, así la api arranca aunque Valkey no responda; registrarlo otra vez
 * no lo duplica.
 */
import { UnrecoverableError, type Job, type Queue } from 'bullmq';
import type { Logger } from '../logger/logger';

export const SCHEDULE_QUEUE = 'schedule';
export const SESSION_CLEANUP_JOB = 'session-cleanup';

const DAY_SECONDS = 24 * 60 * 60;

export interface ScheduleHandlers {
  readonly [SESSION_CLEANUP_JOB]: () => Promise<void>;
}

/** @throws {UnrecoverableError} Si el trabajo no existe: no se reintenta. */
export function scheduleProcessor(handlers: ScheduleHandlers) {
  return async ({ name }: Pick<Job, 'name'>): Promise<void> => {
    if (name !== SESSION_CLEANUP_JOB) {
      throw new UnrecoverableError('Unknown job name in the schedule queue');
    }
    await handlers[name]();
  };
}

/** La limpieza corre todos los días a las 04:00 de Chile. */
export async function registerSchedules(
  queue: Pick<Queue, 'upsertJobScheduler'>,
  logger: Logger,
): Promise<void> {
  try {
    await queue.upsertJobScheduler(
      SESSION_CLEANUP_JOB,
      { pattern: '0 0 4 * * *', tz: 'America/Santiago' },
      {
        name: SESSION_CLEANUP_JOB,
        opts: {
          attempts: 5,
          backoff: { type: 'exponential', delay: 60_000 },
          removeOnComplete: { age: 7 * DAY_SECONDS },
          removeOnFail: false,
        },
      },
    );
  } catch (err) {
    logger.warn({ err }, 'Could not register the scheduled jobs');
  }
}
