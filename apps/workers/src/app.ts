import { SYSTEM_PING_QUEUE } from '@app/types';
import { Context, Effect, Layer, ManagedRuntime } from 'effect';
import type { Env } from './config/env.validation';
import {
  closeServer,
  createHealthServer,
  listen,
} from './health/health.server';
import { createWorker } from './jobs/create-worker';
import { processSystemPing } from './jobs/system-ping.processor';
import type { Logger } from './logging/logger';
import {
  closeWorker,
  DEFAULT_SHUTDOWN_TIMEOUTS,
  type ShutdownTimeouts,
} from './shutdown/close-worker';
import { ValkeyConnections } from './valkey/connections';

export interface WorkersOptions {
  /** `HEALTH_PORT: 0` elige un puerto libre (pruebas). */
  env: Pick<Env, 'VALKEY_URL' | 'HEALTH_PORT'>;
  logger: Logger;
  shutdownTimeouts?: ShutdownTimeouts;
}

class HealthEndpoint extends Context.Service<
  HealthEndpoint,
  { readonly port: number }
>()('@app/workers/HealthEndpoint') {}

/**
 * Recursos del proceso. Effect los libera en orden inverso al de adquisición:
 * primero los workers (la salud sigue respondiendo, con 503, mientras terminan),
 * luego el servidor de salud y al final su conexión.
 *
 * Nada aquí espera a que Valkey responda: el proceso arranca sin él, se declara
 * no sano y se conecta cuando vuelve.
 */
function workersLayer({
  env,
  logger,
  shutdownTimeouts = DEFAULT_SHUTDOWN_TIMEOUTS,
}: WorkersOptions) {
  const acquire = Effect.gen(function* () {
    // La salud usa su propia conexión: BullMQ 6 no expone la de sus workers.
    // Sin cola sin conexión, `PING` falla enseguida cuando Valkey no está.
    const healthConnections = yield* Effect.acquireRelease(
      Effect.sync(() => new ValkeyConnections(env.VALKEY_URL, logger)),
      (connections) => Effect.promise(() => connections.close()),
    );
    const healthClient = healthConnections.create('health', {
      enableOfflineQueue: false,
      maxRetriesPerRequest: 0,
      commandTimeout: 1500,
    });

    let stopping = false;
    let workersRunning: () => boolean = () => false;

    const server = yield* Effect.acquireRelease(
      Effect.sync(() =>
        createHealthServer({
          pingValkey: () => healthClient.ping(),
          workersRunning: () => !stopping && workersRunning(),
        }),
      ),
      (httpServer) => Effect.promise(() => closeServer(httpServer)),
    );
    const port = yield* Effect.tryPromise(() =>
      listen(server, env.HEALTH_PORT),
    );

    yield* Effect.acquireRelease(
      Effect.sync(() => {
        const connections = new ValkeyConnections(env.VALKEY_URL, logger);
        // BullMQ exige `maxRetriesPerRequest: null` en las conexiones de worker.
        const worker = createWorker(
          SYSTEM_PING_QUEUE,
          processSystemPing,
          connections.create(SYSTEM_PING_QUEUE, { maxRetriesPerRequest: null }),
          logger,
        );
        workersRunning = () => worker.isRunning();
        return { worker, connections };
      }),
      ({ worker, connections }) =>
        Effect.promise(async () => {
          stopping = true;
          await closeWorker(worker, connections, shutdownTimeouts, logger);
          await connections.close();
        }),
    );

    return { port };
  });

  return Layer.effect(HealthEndpoint, acquire);
}

/**
 * Arma los workers para el proceso y para las pruebas de integración.
 *
 * `start` devuelve el puerto de salud en uso. `stop` apaga todo en tiempo
 * acotado, aunque Valkey no responda.
 */
export function createWorkers(options: WorkersOptions) {
  const runtime = ManagedRuntime.make(workersLayer(options));
  return {
    async start(): Promise<{ healthPort: number }> {
      const endpoint = await runtime.runPromise(HealthEndpoint);
      return { healthPort: endpoint.port };
    },
    stop(): Promise<void> {
      return runtime.dispose();
    },
  };
}
