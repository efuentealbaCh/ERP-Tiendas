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
import { z } from 'zod';
import type { Mailer } from './mailer';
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

/** Solo el código de nodemailer y la respuesta numérica del servidor. */
function deliveryFailure(error: unknown): Error {
  const { code, responseCode } = (error ?? {}) as {
    code?: unknown;
    responseCode?: unknown;
  };
  const known = [
    typeof code === 'string' && /^[A-Z_]{1,30}$/.test(code) ? code : null,
    typeof responseCode === 'number' ? String(responseCode) : null,
  ].filter((part) => part !== null);
  return new Error(`SMTP delivery failed (${known.join(', ') || 'unknown'})`);
}

/**
 * @throws UnrecoverableError si el trabajo no es válido (no se reintenta), o un
 * error sin datos si el envío falla (BullMQ lo reintenta).
 */
export function createEmailProcessor(mailer: Mailer) {
  return async ({ id, name, data }: EmailJobInput): Promise<void> => {
    const job = id ? read(name, data) : null;
    if (!job) throw invalidJob();
    try {
      await mailer.send({ to: job.to, id: id!, ...job.email });
    } catch (error) {
      // Sin `cause`: el error original repite el destinatario.
      throw deliveryFailure(error);
    }
  };
}
