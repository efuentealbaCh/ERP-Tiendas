import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Context, Effect, Layer, ManagedRuntime } from 'effect';
import type { ApiEnv } from './config/env.validation';
import { createExpressApp } from './http/express-app';
import { closeHttpServer, listen } from './http/http-server';
import {
  closePostgresPool,
  createPostgresPool,
} from './infra/database/postgres';
import type { Logger } from './infra/logger/logger';
import { closeValkeyClient, createValkeyClient } from './infra/valkey/valkey';
import { createRoutes } from './services';

/** Plazos en milisegundos. */
export interface ApiTimeouts {
  /** Respuesta de cada dependencia en `/api/health`. */
  readonly healthMs: number;
  /** Solicitudes en curso al apagar. */
  readonly httpDrainMs: number;
  readonly valkeyCloseMs: number;
  readonly postgresCloseMs: number;
}

// La suma de los plazos de cierre queda bajo `SHUTDOWN_DEADLINE_MS`.
export const DEFAULT_TIMEOUTS: ApiTimeouts = {
  healthMs: 2_000,
  httpDrainMs: 5_000,
  valkeyCloseMs: 1_000,
  postgresCloseMs: 2_000,
};

export interface ApiOptions {
  readonly env: Pick<ApiEnv, 'DATABASE_URL' | 'VALKEY_URL'>;
  readonly logger: Logger;
  readonly timeouts?: Partial<ApiTimeouts>;
}

export interface Api {
  listen(port: number, host?: string): Promise<AddressInfo>;
  /** Libera todos los recursos. Llamarlo otra vez devuelve la misma espera. */
  close(): Promise<void>;
}

class ApiServer extends Context.Service<ApiServer, Server>()('ApiServer') {}

/**
 * Capa dueña de los recursos. Todos se adquieren en el mismo scope, uno tras
 * otro, así que se liberan en orden inverso: primero el servidor HTTP (deja de
 * entrar trabajo), luego Valkey y al final PostgreSQL.
 */
function apiLayer({ env, logger, timeouts }: ApiOptions) {
  const limits = { ...DEFAULT_TIMEOUTS, ...timeouts };

  const resource = <A>(
    name: string,
    open: () => A,
    close: (value: A) => Promise<void>,
  ) =>
    Effect.acquireRelease(Effect.sync(open), (value) =>
      // Un cierre que falla se registra y no impide liberar lo demás.
      Effect.promise(async () => {
        try {
          await close(value);
          logger.info({ resource: name }, 'Resource released');
        } catch (err) {
          logger.error({ err, resource: name }, 'Failed to release resource');
        }
      }),
    );

  return Layer.effect(
    ApiServer,
    Effect.gen(function* () {
      const postgres = yield* resource(
        'postgres',
        () => createPostgresPool(env.DATABASE_URL, logger),
        (pool) => closePostgresPool(pool, limits.postgresCloseMs),
      );
      const valkey = yield* resource(
        'valkey',
        () => createValkeyClient(env.VALKEY_URL, logger),
        (client) => closeValkeyClient(client, limits.valkeyCloseMs),
      );
      return yield* resource(
        'http',
        () => {
          const routes = createRoutes({
            postgres,
            valkey,
            logger,
            healthTimeoutMs: limits.healthMs,
          });
          return createServer(createExpressApp(routes, logger));
        },
        (server) => closeHttpServer(server, limits.httpDrainMs),
      );
    }),
  );
}

/**
 * Construye la api, para producción y para las pruebas de integración. No
 * escucha hasta llamar a `listen` ni exige que PostgreSQL o Valkey respondan.
 *
 * @throws Si no se pueden crear los recursos; antes libera los ya creados.
 */
export async function createApi(options: ApiOptions): Promise<Api> {
  const runtime = ManagedRuntime.make(apiLayer(options));
  let server: Server;
  try {
    server = await runtime.runPromise(ApiServer);
  } catch (error) {
    await runtime.dispose();
    throw error;
  }

  let closing: Promise<void> | undefined;
  return {
    listen: (port, host) => listen(server, port, host),
    close: () => (closing ??= runtime.dispose()),
  };
}
