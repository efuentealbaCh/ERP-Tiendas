/**
 * Envía los correos de la cola `email`. Repetir un trabajo es seguro: a lo más
 * llega el mismo correo dos veces, con el mismo enlace y el mismo `Message-ID`
 * (SMTP no permite garantizar un único envío). Ningún error repite el
 * destinatario, el enlace ni lo que respondió el servidor: quedan en el log y en
 * Valkey.
 */
import {
  EMAIL_ADDRESS_PATTERN,
  EMAIL_JOBS,
  ROLES,
  type EmailJobPayloads,
} from '@app/types';
import { UnrecoverableError } from 'bullmq';
import { Effect } from 'effect';
import { z } from 'zod';
import { MailerService } from './mailer';
import { renderEmail, type RenderedEmail } from './templates';

const base = {
  // La api ya validó la dirección: aquí rige la misma regla compartida.
  to: z.string().max(254).regex(EMAIL_ADDRESS_PATTERN),
  link: z.url({ protocol: /^https?$/ }),
  expiresAt: z.iso.datetime(),
};
const text = z.string().min(1).max(200);

const schemas = {
  invitation: z.object({
    ...base,
    businessName: text,
    inviterName: text,
    roles: z.array(z.enum(ROLES)).min(1),
  }),
  'password-reset': z.object({ ...base, name: text }),
  'account-setup': z.object(base),
} satisfies {
  [Name in keyof EmailJobPayloads]: z.ZodType<EmailJobPayloads[Name]>;
};

/** Lo que el procesador usa de un trabajo de BullMQ. */
export interface EmailJobInput {
  id?: string;
  name: string;
  data: unknown;
}

function invalidJob(): UnrecoverableError {
  return new UnrecoverableError('Invalid email job');
}

/** @returns `null` si el nombre o los datos no son válidos. */
function read(
  name: string,
  data: unknown,
): { to: string; email: RenderedEmail } | null {
  switch (name) {
    case EMAIL_JOBS.invitation: {
      const parsed = schemas.invitation.safeParse(data);
      return parsed.success
        ? { to: parsed.data.to, email: renderEmail(name, parsed.data) }
        : null;
    }
    case EMAIL_JOBS.passwordReset: {
      const parsed = schemas['password-reset'].safeParse(data);
      return parsed.success
        ? { to: parsed.data.to, email: renderEmail(name, parsed.data) }
        : null;
    }
    case EMAIL_JOBS.accountSetup: {
      const parsed = schemas['account-setup'].safeParse(data);
      return parsed.success
        ? { to: parsed.data.to, email: renderEmail(name, parsed.data) }
        : null;
    }
    default:
      return null;
  }
}

/**
 * Falla con `UnrecoverableError` si el trabajo no es válido (no se reintenta), o
 * con `EmailDeliveryError` si el envío falla (BullMQ lo reintenta).
 */
export const processEmail = Effect.fn('processEmail')(function* ({
  id,
  name,
  data,
}: EmailJobInput) {
  const job = id ? read(name, data) : null;
  if (!job) return yield* Effect.fail(invalidJob());
  const mailer = yield* MailerService;
  yield* mailer.send({ to: job.to, id: id!, ...job.email });
});
