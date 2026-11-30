import { Redis, type RedisOptions } from 'ioredis';
import type { Logger } from '../logging/logger';
import { settlesWithin } from '../shutdown/deadline';

const QUIT_TIMEOUT_MS = 1000;
const MAX_RECONNECT_DELAY_MS = 2000;

/**
 * Conexiones a Valkey de un componente, incluidas las que BullMQ crea con
 * `duplicate()`. Hace falta conocerlas todas porque BullMQ 6 no expone sus
 * clientes y, con Valkey caído, `worker.close()` puede no resolver nunca: la
 * única salida es desconectarlas desde aquí.
 */
export class ValkeyConnections {
  private readonly clients = new Map<Redis, string>();

  constructor(
    private readonly url: string,
    private readonly logger: Logger,
  ) {}

  /** Crea una conexión. No espera a que Valkey responda. */
  create(name: string, options: RedisOptions = {}): Redis {
    return this.track(
      name,
      new Redis(this.url, {
        retryStrategy: (attempt: number) =>
          Math.min(attempt * 200, MAX_RECONNECT_DELAY_MS),
        ...options,
      }),
    );
  }

  /** Nombres de las conexiones abiertas, incluidas las duplicadas. */
  names(): string[] {
    return [...this.clients.values()];
  }

  /** `true` si todas las conexiones están listas para enviar comandos. */
  allReady(): boolean {
    return [...this.clients.keys()].every(
      (client) => client.status === 'ready',
    );
  }

  /** Corta todas las conexiones de inmediato, sin esperar a Valkey. */
  disconnectAll(): void {
    for (const client of this.clients.keys()) client.disconnect();
  }

  /**
   * Cierra todas las conexiones. `quit()` solo se usa si la conexión está lista
   * (y con límite de tiempo), porque no resuelve si Valkey no responde.
   */
  async close(): Promise<void> {
    await Promise.all(
      [...this.clients.keys()].map(async (client) => {
        if (client.status === 'ready') {
          await settlesWithin(client.quit(), QUIT_TIMEOUT_MS);
        }
        client.disconnect();
      }),
    );
    this.clients.clear();
  }

  private track(name: string, client: Redis): Redis {
    // ioredis emite un error en cada reintento: se registra solo el primero de
    // cada caída y la recuperación.
    let failing = false;
    client.on('error', (error: Error) => {
      if (failing) return;
      failing = true;
      this.logger.error(
        { err: error, connection: name },
        'Valkey connection error',
      );
    });
    client.on('ready', () => {
      if (!failing) return;
      failing = false;
      this.logger.info({ connection: name }, 'Valkey connection recovered');
    });

    const duplicate = client.duplicate.bind(client);
    client.duplicate = (override) =>
      this.track(`${name}:duplicate`, duplicate(override));

    this.clients.set(client, name);
    return client;
  }
}
