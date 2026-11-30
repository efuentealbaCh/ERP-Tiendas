import { Effect } from 'effect';
import type { Logger } from '../../infra/logger/logger';

export interface HealthProbe {
  /** Nombre de la dependencia; solo aparece en los logs. */
  readonly name: string;
  /** Se resuelve si la dependencia responde y falla si no. */
  readonly check: () => Promise<unknown>;
}

/** Comprueba las dependencias sin las que la api no puede atender. */
export class HealthService {
  constructor(
    private readonly probes: readonly HealthProbe[],
    private readonly timeoutMs: number,
    private readonly logger: Logger,
  ) {}

  /**
   * Ejecuta las comprobaciones a la vez, cada una con plazo.
   *
   * @returns `true` solo si todas respondieron a tiempo. Nunca falla: el motivo
   * queda en los logs y no sale del servidor.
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
          this.logger.warn(
            { err, dependency: probe.name },
            'Health check failed',
          );
          return false;
        }),
      ),
    );
  }
}
