/**
 * Marco de los comandos de la plataforma: valida el entorno, abre el pool de
 * `erp_platform` y la cola de correos, y cierra todo al terminar. Lo que se le
 * dice a la persona va por la salida estándar y nunca incluye correos, enlaces ni
 * variables.
 */
import { EMAIL_QUEUE, type EmailDelivery } from '@app/types';
import { Queue } from 'bullmq';
import { once } from 'node:events';
import { EnvValidationError, parseCommandEnv } from '../config/env.validation';
import { ApiError } from '../http/api-error';
import {
  closePostgresPool,
  createPostgresPool,
} from '../infra/database/postgres';
import { PlatformDb } from '../infra/database/tenant-db';
import { createLogger } from '../infra/logger/logger';
import { EmailQueue } from '../infra/queue/email-queue';
import {
  closeValkeyClient,
  createValkeyClient,
  type ValkeyClient,
} from '../infra/valkey/valkey';
import { withDeadline } from '../infra/with-deadline';
import { OperatorError } from '../modules/platform/operators.service';
import { createPlatformModule } from '../modules/platform/platform.factory';

/** Cuánto se espera a Valkey antes de seguir sin poder encolar. */
const VALKEY_WAIT_MS = 5_000;
const CLOSE_MS = 2_000;

/** Argumentos mal escritos: se muestra cómo se usa el comando. */
export class UsageError extends Error {
  override readonly name = 'UsageError';
}

export function print(line: string): void {
  process.stdout.write(`${line}\n`);
}

export function describeDelivery(delivery: EmailDelivery): string {
  return delivery === 'queued'
    ? 'El correo quedó en la cola.'
    : 'Atención: el correo no se pudo encolar (¿está Valkey disponible?).';
}

async function waitUntilReady(client: ValkeyClient): Promise<void> {
  if (client.status === 'ready') return;
  try {
    await withDeadline(once(client, 'ready'), VALKEY_WAIT_MS, 'Valkey');
  } catch {
    // Sin cola el cambio se guarda igual y se avisa que no se envió.
  }
}

export type PlatformModule = ReturnType<typeof createPlatformModule>;

export interface Command<Input> {
  /** Cómo se escribe el comando. */
  readonly usage: string;
  /** @throws {UsageError} Si los argumentos no sirven. */
  parse(args: string[]): Input;
  run(services: PlatformModule, input: Input): Promise<void>;
}

async function execute<Input>(command: Command<Input>): Promise<void> {
  const input = command.parse(process.argv.slice(2));
  const env = parseCommandEnv(process.env);
  const logger = createLogger({ service: 'api-command', level: env.LOG_LEVEL });
  const pool = createPostgresPool(env.DATABASE_URL_PLATFORM, logger, {
    applicationName: 'erp-command',
    max: 1,
  });
  const valkey = createValkeyClient(env.VALKEY_URL, logger);
  const queue = new Queue(EMAIL_QUEUE, { connection: valkey });
  queue.on('error', (err) => logger.debug({ err }, 'Queue error'));
  try {
    await waitUntilReady(valkey);
    await command.run(
      createPlatformModule({
        db: new PlatformDb(pool),
        emails: new EmailQueue(queue, valkey, logger, CLOSE_MS),
        appUrl: env.APP_URL,
      }),
      input,
    );
  } finally {
    if (valkey.status === 'ready') await queue.close();
    await closeValkeyClient(valkey, CLOSE_MS);
    await closePostgresPool(pool, CLOSE_MS);
  }
}

/** Ejecuta el comando y termina con código 1 si falla. */
export function runCommand<Input>(command: Command<Input>): void {
  execute(command).catch((error: unknown) => {
    process.exitCode = 1;
    if (error instanceof UsageError) {
      print(`${error.message}\nUso: ${command.usage}`);
    } else if (
      error instanceof EnvValidationError ||
      error instanceof OperatorError ||
      error instanceof ApiError
    ) {
      print(error.message);
    } else {
      createLogger({ service: 'api-command', level: 'info' }).fatal(
        { err: error },
        'Command failed',
      );
    }
  });
}
