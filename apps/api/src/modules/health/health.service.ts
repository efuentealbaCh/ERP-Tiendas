import { Context, Effect } from 'effect';
import { createLogThrottle } from '../../infra/log-throttle';
import type { Logger } from '../../infra/logger/logger';

export interface HealthProbe {
  /** Nombre de la dependencia; solo aparece en los logs. */
  readonly name: string;
  /** Se resuelve si la dependencia responde y falla si no. */
  readonly check: () => Promise<unknown>;
}

const WARN_INTERVAL_MS = 60_000;

/** Comprueba las dependencias sin las que la api no puede atender. */
export function makeHealthService(
  probes: readonly HealthProbe[],
  timeoutMs: number,
  logger: Logger,
  now: () => number = Date.now,
) {
  // `/api/health` es público: sin esto, una caída escribe un aviso por llamada.
  const shouldWarn = createLogThrottle(WARN_INTERVAL_MS, now);

  const run = (probe: HealthProbe): Effect.Effect<boolean> =>
    Effect.tryPromise({
      try: () => probe.check(),
      catch: (error) => error,
    }).pipe(
      Effect.timeoutOrElse({
        duration: timeoutMs,
        orElse: () => Effect.fail(new Error(`No reply within ${timeoutMs} ms`)),
      }),
      Effect.as(true),
      Effect.catch((err) =>
        Effect.sync(() => {
          if (shouldWarn(probe.name)) {
            logger.warn({ err, dependency: probe.name }, 'Health check failed');
          }
          return false;
        }),
      ),
    );

  return {
    /**
     * Ejecuta las comprobaciones a la vez, cada una con plazo.
     *
     * @returns `true` solo si todas respondieron a tiempo. Nunca falla: el
     * motivo queda en los logs (a lo más una vez por minuto y dependencia) y no
     * sale del servidor.
     */
    isHealthy: (): Effect.Effect<boolean> =>
      Effect.forEach(probes, run, { concurrency: 'unbounded' }).pipe(
        Effect.map((results) => results.every(Boolean)),
      ),
  };
}

export class HealthService extends Context.Service<
  HealthService,
  ReturnType<typeof makeHealthService>
>()('@app/api/HealthService') {}
