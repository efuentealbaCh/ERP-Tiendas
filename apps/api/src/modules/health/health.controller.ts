import { Effect } from 'effect';
import { apiError } from '../../http/api-error';
import type { Route } from '../../http/routes';
import type { HealthService } from './health.service';

/**
 * `GET /api/health`: 200 si PostgreSQL y Valkey responden; 503 si no. Es público
 * y no dice cuál falló ni por qué.
 */
export function healthRoutes(health: HealthService['Service']): Route[] {
  return [
    {
      method: 'get',
      path: '/health',
      policy: { public: true, limit: 'health' },
      handler: (_request, response) =>
        Effect.gen(function* () {
          response.setHeader('Cache-Control', 'no-store');
          if (!(yield* health.isHealthy())) {
            return yield* apiError(
              503,
              'SERVICE_UNAVAILABLE',
              'El servicio no está disponible. Intenta de nuevo en unos minutos.',
            );
          }
          response.status(200).json({ status: 'ok' });
        }),
    },
  ];
}
