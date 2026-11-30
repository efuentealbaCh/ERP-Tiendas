import { createServer, type AddressInfo } from 'node:net';
import { Writable } from 'node:stream';
import { createLogger } from '../logging/logger';

/** Logger que guarda cada línea en memoria para poder revisarla. */
export function captureLogger() {
  const lines: string[] = [];
  const logger = createLogger(
    new Writable({
      write(chunk, _encoding, callback) {
        lines.push(String(chunk));
        callback();
      },
    }),
  );
  return { logger, lines };
}

/** Un puerto local en el que no escucha nadie. */
export function unusedPort(): Promise<number> {
  return new Promise((resolve) => {
    const server = createServer().listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;
      server.close(() => resolve(port));
    });
  });
}

/** Reintenta hasta que `check` devuelva `true`. */
export async function waitFor(
  check: () => Promise<boolean> | boolean,
  timeoutMs = 15_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error('waitFor timed out');
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

/** Variables de correo para las pruebas que no envían nada. */
export const SMTP_TEST_ENV = {
  SMTP_HOST: '127.0.0.1',
  SMTP_PORT: 1025,
  SMTP_SECURE: false,
  MAIL_FROM: 'ERP-Tiendas <no-responder@example.com>',
} as const;
