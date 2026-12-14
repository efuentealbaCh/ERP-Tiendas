/** El envío por SMTP, con nodemailer. */
import { Context, Data, Effect, Layer } from 'effect';
import { createTransport } from 'nodemailer';
import type { Env } from '../config/env.validation';

/** Plazos para que un servidor que no responde no deje colgado el apagado. */
const CONNECT_TIMEOUT_MS = 10_000;
const SOCKET_TIMEOUT_MS = 20_000;

export interface OutgoingEmail {
  /** Una sola dirección. */
  readonly to: string;
  /** Id del trabajo: repetirlo repite también el `Message-ID`. */
  readonly id: string;
  readonly subject: string;
  readonly text: string;
  readonly html: string;
}

export interface Mailer {
  send(email: OutgoingEmail): Promise<void>;
}

export type SmtpEnv = Pick<
  Env,
  | 'SMTP_HOST'
  | 'SMTP_PORT'
  | 'SMTP_SECURE'
  | 'SMTP_USER'
  | 'SMTP_PASS'
  | 'MAIL_FROM'
>;

export function createSmtpMailer(env: SmtpEnv) {
  const authenticated = env.SMTP_USER !== undefined;
  const transport = createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    // Con credenciales, la clave nunca viaja sin cifrar: se exige STARTTLS.
    requireTLS: authenticated && !env.SMTP_SECURE,
    ...(authenticated
      ? { auth: { user: env.SMTP_USER, pass: env.SMTP_PASS } }
      : {}),
    connectionTimeout: CONNECT_TIMEOUT_MS,
    greetingTimeout: CONNECT_TIMEOUT_MS,
    socketTimeout: SOCKET_TIMEOUT_MS,
    // Ningún contenido de un correo lee archivos ni direcciones.
    disableFileAccess: true,
    disableUrlAccess: true,
  });
  /** El dominio del remitente, para el `Message-ID`. */
  const domain = /@([^@>\s]+)>?\s*$/.exec(env.MAIL_FROM)![1]!;

  return {
    async send({ to, id, subject, text, html }: OutgoingEmail): Promise<void> {
      await transport.sendMail({
        from: env.MAIL_FROM,
        // Como objeto: el texto no se interpreta como una lista de direcciones.
        to: { name: '', address: to },
        messageId: `<${id}@${domain}>`,
        subject,
        text,
        html,
      });
    },
    close: (): void => transport.close(),
  };
}

/** El envío falló. El mensaje no lleva datos del correo ni del servidor. */
export class EmailDeliveryError extends Data.TaggedError('EmailDeliveryError')<{
  readonly message: string;
}> {}

/** Solo el código de nodemailer y la respuesta numérica del servidor. */
function deliveryFailure(error: unknown): EmailDeliveryError {
  const { code, responseCode } = (error ?? {}) as {
    code?: unknown;
    responseCode?: unknown;
  };
  const known = [
    typeof code === 'string' && /^[A-Z_]{1,30}$/.test(code) ? code : null,
    typeof responseCode === 'number' ? String(responseCode) : null,
  ].filter((part) => part !== null);
  // Sin `cause`: el error original repite el destinatario.
  return new EmailDeliveryError({
    message: `SMTP delivery failed (${known.join(', ') || 'unknown'})`,
  });
}

export class MailerService extends Context.Service<
  MailerService,
  { send(email: OutgoingEmail): Effect.Effect<void, EmailDeliveryError> }
>()('@app/workers/Mailer') {}

export const makeMailerService = (mailer: Mailer) =>
  MailerService.of({
    send: (email) =>
      Effect.tryPromise({
        try: () => mailer.send(email),
        catch: deliveryFailure,
      }),
  });

/** El transporte SMTP, que se cierra al liberar la capa. */
export const mailerLayer = (env: SmtpEnv) =>
  Layer.effect(
    MailerService,
    Effect.map(
      Effect.acquireRelease(
        Effect.sync(() => createSmtpMailer(env)),
        (transport) => Effect.sync(() => transport.close()),
      ),
      makeMailerService,
    ),
  );
