/**
 * La cola `email`: la api encola y los workers envían. Se encola **después** del
 * `COMMIT`. Si no se puede, el cambio igual queda guardado y quien llama
 * responde `delivery: 'not_queued'`. Nunca se registran los datos del trabajo:
 * llevan el correo y el enlace.
 */
import {
  EMAIL_JOB_OPTIONS,
  type EmailDelivery,
  type EmailJobName,
  type EmailJobPayloads,
} from '@app/types';
import type { Queue } from 'bullmq';
import type { Logger } from '../logger/logger';
import { withDeadline } from '../with-deadline';

export type EmailJob = {
  [Name in EmailJobName]: {
    readonly name: Name;
    /** Determinista: encolar dos veces lo mismo crea un solo trabajo. */
    readonly jobId: string;
    readonly data: EmailJobPayloads[Name];
  };
}[EmailJobName];

export interface EmailSender {
  /** Nunca rechaza. */
  send(job: EmailJob): Promise<EmailDelivery>;
}

export class EmailQueue implements EmailSender {
  constructor(
    private readonly queue: Pick<Queue, 'add'>,
    private readonly connection: { readonly status: string },
    private readonly logger: Logger,
    private readonly timeoutMs: number,
  ) {}

  async send({ name, jobId, data }: EmailJob): Promise<EmailDelivery> {
    try {
      // Sin conexión, BullMQ dejaría el pedido esperando y lo encolaría más
      // tarde, después de haber respondido que no se pudo.
      if (this.connection.status !== 'ready') {
        throw new Error('Valkey is not connected');
      }
      await withDeadline(
        this.queue.add(name, data, { ...EMAIL_JOB_OPTIONS, jobId }),
        this.timeoutMs,
        'Queueing an email',
      );
      return 'queued';
    } catch (err) {
      this.logger.warn({ err, jobId }, 'Email not queued');
      return 'not_queued';
    }
  }
}
