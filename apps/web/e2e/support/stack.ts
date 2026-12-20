/**
 * Lo que la prueba hace por fuera del navegador en el stack local: ejecutar el
 * comando del operador en el contenedor de la api y leer los correos en Mailpit.
 */
import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { expect } from '@playwright/test';

const REPOSITORY = fileURLToPath(new URL('../../../../', import.meta.url));
const COMPOSE = [
  'compose',
  '-f',
  'compose.yaml',
  '-f',
  'compose.prod.yaml',
  '-f',
  'compose.local.yaml',
];
/** Publicado por `compose.local.yaml`, solo en 127.0.0.1. */
const MAILPIT = 'http://127.0.0.1:8025/api/v1';

/** Distinto en cada ejecución: la base conserva lo de las anteriores. */
export const newRunId = () =>
  `${Date.now().toString(36)}${randomBytes(3).toString('hex')}`;

/** Una clave por cuenta y ejecución: no queda ninguna conocida en el stack. */
export const newPassword = () => `e2e ${randomBytes(18).toString('base64url')}`;

/** Un comando de `dist/cli`, dentro de la imagen de la api. */
async function runCli(script: string, ...args: string[]): Promise<void> {
  await promisify(execFile)(
    'docker',
    [
      ...COMPOSE,
      'exec',
      '-T',
      'api',
      'bun',
      '--no-env-file',
      `dist/cli/${script}`,
      ...args,
    ],
    { cwd: REPOSITORY, timeout: 60_000 },
  );
}

/** `pnpm platform:create <email>`. */
export const createOperator = (email: string) =>
  runCli('platform-create.js', email);

/**
 * `pnpm business:create <name> <owner-email> --operator <email>`: el negocio
 * con la invitación de su dueño, sin pasar por la pantalla del operador.
 */
export const createBusiness = (
  name: string,
  ownerEmail: string,
  operatorEmail: string,
) =>
  runCli('business-create.js', name, ownerEmail, '--operator', operatorEmail);

interface MailSummary {
  ID: string;
}

async function mailpit<T>(path: string): Promise<T> {
  const response = await fetch(`${MAILPIT}${path}`, {
    signal: AbortSignal.timeout(5_000),
  });
  if (!response.ok) throw new Error(`Mailpit answered ${response.status}`);
  return (await response.json()) as T;
}

/**
 * Espera el correo para esa dirección con un enlace de la app y lo devuelve.
 * Cada dirección de la prueba recibe un solo enlace de cada pantalla.
 *
 * @param screen La pantalla que abre el enlace.
 */
export async function emailedLink(
  to: string,
  screen: 'recuperar' | 'invitacion',
): Promise<string> {
  const pattern = new RegExp(`https://localhost/${screen}#token=[^\\s"<]+`);
  let link: string | undefined;
  await expect
    .poll(
      async () => {
        const { messages } = await mailpit<{ messages: MailSummary[] }>(
          `/search?query=${encodeURIComponent(`to:"${to}"`)}`,
        );
        for (const { ID } of messages) {
          const { Text } = await mailpit<{ Text: string }>(`/message/${ID}`);
          link ??= pattern.exec(Text)?.[0];
        }
        return link !== undefined;
      },
      {
        message: `an email with a /${screen} link (is Mailpit on 127.0.0.1:8025?)`,
        timeout: 30_000,
      },
    )
    .toBe(true);
  return link!;
}
