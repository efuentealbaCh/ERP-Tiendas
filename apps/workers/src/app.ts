import { EMAIL_QUEUE, SYSTEM_PING_QUEUE } from '@app/types';
import type { Processor } from 'bullmq';
import { Context, Effect, Layer, ManagedRuntime } from 'effect';
import type { Env } from './config/env.validation';
import { processEmail } from './email/email.processor';
import { MailerService, mailerLayer, type SmtpEnv } from './email/mailer';
import {
  closeServer,
  createHealthServer,
  listen,
} from './health/health.server';
import { createWorker } from './jobs/create-worker';
import { processSystemPing } from './jobs/system-ping.processor';
import { LoggerService, type Logger } from './logging/logger';
import {
  closeWorker,
  DEFAULT_SHUTDOWN_TIMEOUTS,
  type ShutdownTimeouts,
} from './shutdown/close-worker';
import { ValkeyConnections } from './valkey/connections';

export interface WorkersOptions {
  /** `HEALTH_PORT: 0` elige un puerto libre (pruebas). */
  env: Pick<Env, 'VALKEY_URL' | 'HEALTH_PORT'> & SmtpEnv;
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
 * luego el servidor de salud y su conexión, y al final el transporte de correo.
 * Los workers se cierran a la vez, así el apagado tarda lo mismo que con uno
 * solo.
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
    const logger = yield* LoggerService;
    // Los trabajos corren con estos servicios y fuera del runtime: al liberarlo,
    // los que están en curso terminan durante el drenaje en vez de
    // interrumpirse.
    const run = Effect.runPromiseWith(yield* Effect.context<MailerService>());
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

    /** Un worker con sus propias conexiones, para poder cortarlas solas. */
    const start = <Data, Result>(
      queue: string,
      processor: Processor<Data, Result>,
    ) => {
      const connections = new ValkeyConnections(env.VALKEY_URL, logger);
      // BullMQ exige `maxRetriesPerRequest: null` en las conexiones de worker.
      const worker = createWorker(
        queue,
        processor,
        connections.create(queue, { maxRetriesPerRequest: null }),
        logger,
      );
      return {
        isRunning: () => worker.isRunning(),
        async stop() {
          await closeWorker(worker, connections, shutdownTimeouts, logger);
          await connections.close();
        },
      };
    };

    yield* Effect.acquireRelease(
      Effect.sync(() => {
        const workers = [
          start(SYSTEM_PING_QUEUE, (job) => run(processSystemPing(job))),
          start(EMAIL_QUEUE, (job) => run(processEmail(job))),
        ];
        workersRunning = () => workers.every((worker) => worker.isRunning());
        return workers;
      }),
      (workers) =>
        Effect.promise(async () => {
          stopping = true;
          await Promise.all(workers.map((worker) => worker.stop()));
        }),
    );

    return { port };
  });

  return Layer.effect(HealthEndpoint, acquire).pipe(
    Layer.provide(
      Layer.merge(mailerLayer(env), Layer.succeed(LoggerService, logger)),
    ),
  );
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
