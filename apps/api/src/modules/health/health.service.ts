import { Effect } from 'effect';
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
export class HealthService {
  // `/api/health` es público: sin esto, una caída escribe un aviso por llamada.
  private readonly shouldWarn: (dependency: string) => boolean;

  constructor(
    private readonly probes: readonly HealthProbe[],
    private readonly timeoutMs: number,
    private readonly logger: Logger,
    now: () => number = Date.now,
  ) {
    this.shouldWarn = createLogThrottle(WARN_INTERVAL_MS, now);
  }

  /**
   * Ejecuta las comprobaciones a la vez, cada una con plazo.
   *
   * @returns `true` solo si todas respondieron a tiempo. Nunca falla: el motivo
   * queda en los logs (a lo más una vez por minuto y dependencia) y no sale del
   * servidor.
   */
  isHealthy(): Effect.Effect<boolean> {
    return Effect.forEach(this.probes, (probe) => this.run(probe), {
      concurrency: 'unbounded',
    }).pipe(Effect.map((results) => results.every(Boolean)));
  }

  private run(probe: HealthProbe): Effect.Effect<boolean> {
    return Effect.tryPromise({
      try: () => probe.check(),
      catch: (error) => error,
    }).pipe(
      Effect.timeoutOrElse({
        duration: this.timeoutMs,
        orElse: () =>
          Effect.fail(new Error(`No reply within ${this.timeoutMs} ms`)),
      }),
      Effect.as(true),
      Effect.catch((err) =>
        Effect.sync(() => {
          if (this.shouldWarn(probe.name)) {
            this.logger.warn(
              { err, dependency: probe.name },
              'Health check failed',
            );
          }
          return false;
        }),
      ),
    );
  }
}
