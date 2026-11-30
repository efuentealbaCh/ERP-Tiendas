/** El correo de un enlace de un solo uso (`…/recuperar#token=…`). */
import { EMAIL_JOBS, type OneTimeTokenPurpose } from '@app/types';
import type { EmailJob } from '../../infra/queue/email-queue';

export interface OneTimeLink {
  /** Id de la fila: hace determinista el `jobId`. */
  readonly id: string;
  readonly token: string;
  readonly expiresAt: Date;
}

const jobId = (purpose: OneTimeTokenPurpose, { id }: OneTimeLink) =>
  `email-${purpose}-${id}`;

/** El token va en el fragmento: el navegador no lo envía al servidor. */
const common = (appUrl: string, to: string, link: OneTimeLink) => ({
  to,
  link: `${appUrl}/recuperar#token=${link.token}`,
  expiresAt: link.expiresAt.toISOString(),
});

export function passwordResetEmail(
  appUrl: string,
  account: { readonly email: string; readonly name: string },
  link: OneTimeLink,
): EmailJob {
  return {
    name: EMAIL_JOBS.passwordReset,
    jobId: jobId('password_reset', link),
    data: { ...common(appUrl, account.email, link), name: account.name },
  };
}

export function accountSetupEmail(
  appUrl: string,
  email: string,
  link: OneTimeLink,
): EmailJob {
  return {
    name: EMAIL_JOBS.accountSetup,
    jobId: jobId('account_setup', link),
    data: common(appUrl, email, link),
  };
}
