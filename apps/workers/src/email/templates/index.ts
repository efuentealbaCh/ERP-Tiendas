/** El texto en español de cada correo. */
import {
  ROLE_LABELS,
  type EmailJobName,
  type EmailJobPayloads,
} from '@app/types';
import { formatDeadline, render, type EmailContent } from './layout';

export type { RenderedEmail } from './layout';

const expiry = (expiresAt: string) =>
  `El enlace sirve una sola vez y vence el ${formatDeadline(expiresAt)} ` +
  '(hora de Chile).';

const TEMPLATES: {
  readonly [Name in EmailJobName]: (
    data: EmailJobPayloads[Name],
  ) => EmailContent;
} = {
  invitation: ({ businessName, inviterName, roles, link, expiresAt }) => ({
    subject: `Te invitaron a ${businessName}`,
    paragraphs: [
      `${inviterName} te invitó a ${businessName}.`,
      `Tus roles: ${roles.map((role) => ROLE_LABELS[role]).join(', ')}.`,
    ],
    action: { label: 'Aceptar la invitación', url: link },
    footer: [
      expiry(expiresAt),
      'Si no esperabas esta invitación, puedes ignorar este correo.',
    ],
  }),

  'password-reset': ({ name, link, expiresAt }) => ({
    subject: 'Cambia tu clave',
    paragraphs: [`Hola, ${name}:`, 'Pediste cambiar la clave de tu cuenta.'],
    action: { label: 'Elegir una clave nueva', url: link },
    footer: [
      expiry(expiresAt),
      'Si no lo pediste, puedes ignorar este correo: tu clave no cambia.',
    ],
  }),

  'account-setup': ({ link, expiresAt }) => ({
    subject: 'Activa tu cuenta de operador',
    paragraphs: [
      'Te crearon una cuenta de operador de la plataforma.',
      'Para usarla, elige tu nombre y tu clave.',
    ],
    action: { label: 'Activar la cuenta', url: link },
    footer: [
      expiry(expiresAt),
      'Si no esperabas este correo, puedes ignorarlo.',
    ],
  }),
};

export function renderEmail<Name extends EmailJobName>(
  name: Name,
  data: EmailJobPayloads[Name],
) {
  return render(TEMPLATES[name](data));
}
