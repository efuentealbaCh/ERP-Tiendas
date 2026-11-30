import type { IsoDateTime } from './common.js';
import type { Role } from './index.js';

/**
 * Contrato de la cola `email`: la api encola y los workers envían por SMTP.
 * Los payloads llevan los datos ya resueltos (no hay en la base de datos un
 * token del que reconstruir el enlace). **Nunca se registran en logs.**
 *
 * `jobId` determinista (lo arma quien encola):
 * - invitación: `email-invitation-<invitationId>-<sentCount>`
 * - recuperación y activación: `email-<purpose>-<oneTimeTokenId>`
 */
export const EMAIL_QUEUE = 'email';

/**
 * Una sola dirección, sin separadores que SMTP lea como lista o nombre. La
 * aplican la api al recibirla y los workers antes de enviar: si no coinciden, un
 * correo quedaría «en cola» y nunca saldría.
 */
export const EMAIL_ADDRESS_PATTERN =
  /^[^\s\p{Cc}@,;:<>()[\]"\\]+@[^\s\p{Cc}@,;:<>()[\]"\\]+$/u;

export const EMAIL_JOBS = {
  invitation: 'invitation',
  passwordReset: 'password-reset',
  accountSetup: 'account-setup',
} as const;
export type EmailJobName = (typeof EMAIL_JOBS)[keyof typeof EMAIL_JOBS];

interface EmailBase {
  /** Correo de destino, ya normalizado. */
  to: string;
  /** Enlace con el token en el fragmento (`…#token=…`). */
  link: string;
  expiresAt: IsoDateTime;
}

export interface InvitationEmailPayload extends EmailBase {
  businessName: string;
  /** «Plataforma» cuando invita el operador. */
  inviterName: string;
  roles: Role[];
}

export interface PasswordResetEmailPayload extends EmailBase {
  name: string;
}

export type AccountSetupEmailPayload = EmailBase;

export interface EmailJobPayloads {
  invitation: InvitationEmailPayload;
  'password-reset': PasswordResetEmailPayload;
  'account-setup': AccountSetupEmailPayload;
}

/**
 * Reintentos con espera exponencial. Los completados se borran pasada una hora
 * (lo justo para que el `jobId` evite un doble encolado) y no dejan enlaces
 * vigentes en Valkey; los fallidos se conservan (regla de CLAUDE.md) y su
 * enlace vence a las 24 h.
 */
export const EMAIL_JOB_OPTIONS = {
  attempts: 5,
  backoff: { type: 'exponential', delay: 10_000 },
  removeOnComplete: { age: 3600 },
  removeOnFail: false,
} as const;
