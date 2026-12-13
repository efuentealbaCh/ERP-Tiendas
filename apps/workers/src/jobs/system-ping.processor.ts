import {
  SYSTEM_PING_JOB,
  type SystemPingPayload,
  type SystemPingResult,
} from '@app/types';
import { UnrecoverableError } from 'bullmq';
import { Effect } from 'effect';
import { z } from 'zod';

const payloadSchema = z.object({
  pingId: z.uuid(),
  sentAt: z.iso.datetime(),
}) satisfies z.ZodType<SystemPingPayload>;

/** Lo que el procesador usa de un trabajo de BullMQ. */
export interface SystemPingJob {
  name: string;
  data: unknown;
}

/**
 * Devuelve el mismo ping que recibe. No tiene efectos, así que es seguro
 * ejecutarlo varias veces. Falla con `UnrecoverableError` si el trabajo o su
 * payload no son válidos: no se reintenta y queda en `failed`. El mensaje no
 * repite el payload.
 */
export const processSystemPing = Effect.fn('processSystemPing')(function* (
  job: SystemPingJob,
): Effect.fn.Return<SystemPingResult, UnrecoverableError> {
  if (job.name !== SYSTEM_PING_JOB) {
    return yield* Effect.fail(
      new UnrecoverableError('Unknown job name in the system ping queue'),
    );
  }
  const payload = payloadSchema.safeParse(job.data);
  if (!payload.success) {
    return yield* Effect.fail(
      new UnrecoverableError('Invalid system ping payload'),
    );
  }
  return payload.data;
});
