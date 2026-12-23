import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Context, Effect, Layer, ManagedRuntime } from 'effect';
import type { Pool } from 'pg';
import type { ApiEnv } from './config/env.validation';
import { createExpressApp } from './http/express-app';
import { closeHttpServer, listen } from './http/http-server';
import {
  closePostgresPool,
  createPostgresPool,
} from './infra/database/postgres';
import { PlatformDb, TenantDb } from './infra/database/tenant-db';
import type { Logger } from './infra/logger/logger';
import { createApiQueues } from './infra/queue/api-queues';
import {
  createMediaStorage,
  MediaStorage,
  type MediaStorageEnv,
} from './infra/storage/media-storage';
import {
  closeValkeyClient,
  createValkeyClient,
  type ValkeyClient,
} from './infra/valkey/valkey';
import { ApiWiring, apiWiringLayer } from './services';

/** Plazos en milisegundos. */
export interface ApiTimeouts {
  /** Respuesta de cada dependencia en `/api/health`. */
  readonly healthMs: number;
  /** Respuesta del contador de límites en Valkey. */
  readonly rateLimitMs: number;
  /** Solicitudes en curso al apagar. */
  readonly httpDrainMs: number;
  readonly valkeyCloseMs: number;
  readonly postgresCloseMs: number;
}

// La suma de los plazos de cierre queda bajo `SHUTDOWN_DEADLINE_MS`.
export const DEFAULT_TIMEOUTS: ApiTimeouts = {
  healthMs: 2_000,
  rateLimitMs: 1_000,
  httpDrainMs: 5_000,
  valkeyCloseMs: 1_000,
  postgresCloseMs: 2_000,
};

export interface ApiOptions {
  readonly env: Pick<
    ApiEnv,
    | 'DATABASE_URL'
    | 'DATABASE_URL_PLATFORM'
    | 'VALKEY_URL'
    | 'APP_URL'
    | 'NODE_ENV'
    | 'BETTER_AUTH_SECRET'
  > &
    MediaStorageEnv;
  readonly logger: Logger;
  readonly timeouts?: Partial<ApiTimeouts>;
}

export interface Api {
  listen(port: number, host?: string): Promise<AddressInfo>;
  /** Libera todos los recursos. Llamarlo otra vez devuelve la misma espera. */
  close(): Promise<void>;
}

/** El módulo del operador hace pocas consultas: no necesita más conexiones. */
const PLATFORM_POOL_MAX = 3;

/**
 * Espera varios cierres a la vez; si alguno falla, informa el primer error
 * después de esperar a los demás.
 */
async function closeAll(closings: readonly Promise<void>[]): Promise<void> {
  const results = await Promise.allSettled(closings);
  const failure = results.find((result) => result.status === 'rejected');
  if (failure) throw failure.reason;
}

/** Pools de `erp_app` y `erp_platform`. */
class Postgres extends Context.Service<
  Postgres,
  { readonly app: Pool; readonly platform: Pool }
>()('@app/api/Postgres') {}

/** El cliente de Valkey y las colas que lo usan. */
class Valkey extends Context.Service<
  Valkey,
  {
    readonly client: ValkeyClient;
    readonly queues: ReturnType<typeof createApiQueues>;
  }
>()('@app/api/Valkey') {}

class ApiServer extends Context.Service<ApiServer, Server>()(
  '@app/api/ApiServer',
) {}

/**
 * Capa dueña de los recursos. Cada uno depende del anterior, así que se liberan
 * en orden inverso: primero el servidor HTTP (deja de entrar trabajo), luego
 * Valkey con sus colas, después PostgreSQL y al final el cliente de Garage.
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

  // Los dos pools se cierran juntos y en paralelo, con el mismo plazo: así el
  // apagado sigue cabiendo en `SHUTDOWN_DEADLINE_MS`.
  const postgresLayer = Layer.effect(
    Postgres,
    resource(
      'postgres',
      () => ({
        app: createPostgresPool(env.DATABASE_URL, logger),
        platform: createPostgresPool(env.DATABASE_URL_PLATFORM, logger, {
          applicationName: 'erp-api-platform',
          max: PLATFORM_POOL_MAX,
        }),
      }),
      (pools) =>
        closeAll(
          Object.values(pools).map((pool) =>
            closePostgresPool(pool, limits.postgresCloseMs),
          ),
        ),
    ),
  );

  // Las colas usan Valkey: se cierran con él y en paralelo, con el mismo plazo,
  // para que el apagado siga cabiendo en `SHUTDOWN_DEADLINE_MS`.
  const valkeyLayer = Layer.effect(
    Valkey,
    resource(
      'valkey',
      () => {
        const client = createValkeyClient(env.VALKEY_URL, logger);
        return {
          client,
          queues: createApiQueues(client, env.VALKEY_URL, logger),
        };
      },
      ({ client, queues }) =>
        closeAll([
          queues.close(limits.valkeyCloseMs),
          closeValkeyClient(client, limits.valkeyCloseMs),
        ]),
    ),
  );

  // Crear el cliente no conecta con Garage: si está caído, solo fallan las fotos.
  const mediaLayer = Layer.effect(
    MediaStorage,
    resource(
      'media-storage',
      () => createMediaStorage(env, logger),
      async (storage) => storage.close(),
    ),
  );

  const wiringLayer = Layer.unwrap(
    Effect.gen(function* () {
      const postgres = yield* Postgres;
      const valkey = yield* Valkey;
      const media = yield* MediaStorage;
      return apiWiringLayer({
        env,
        postgres: postgres.app,
        tenantDb: new TenantDb(postgres.app),
        platformDb: new PlatformDb(postgres.platform),
        valkey: valkey.client,
        emails: valkey.queues.emails,
        media,
        logger,
        healthTimeoutMs: limits.healthMs,
        rateLimitTimeoutMs: limits.rateLimitMs,
      });
    }),
  );

  const serverLayer = Layer.effect(
    ApiServer,
    Effect.gen(function* () {
      const { queues } = yield* Valkey;
      const { routes, access, schedules } = yield* ApiWiring;
      return yield* resource(
        'http',
        () => {
          const server = createServer(createExpressApp(routes, logger, access));
          queues.startSchedules(schedules);
          return server;
        },
        (server) => closeHttpServer(server, limits.httpDrainMs),
      );
    }),
  );

  return serverLayer.pipe(
    Layer.provide(wiringLayer),
    Layer.provide(
      valkeyLayer.pipe(
        Layer.provideMerge(postgresLayer.pipe(Layer.provideMerge(mediaLayer))),
      ),
    ),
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
