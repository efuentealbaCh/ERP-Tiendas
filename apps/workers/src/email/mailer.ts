/** El envío por SMTP, con nodemailer. */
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
