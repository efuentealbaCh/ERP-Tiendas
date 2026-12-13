/**
 * Limpieza diaria de sesiones y enlaces vencidos (diseño de la fase 1, sección
 * 6.2). Repetirla no cambia nada.
 */
import { Context, Effect, Layer } from 'effect';
import { LoggerService, TenantDbService } from '../../infra/context';
import { dbEffect } from '../../infra/database/errors';
import type { ServiceError } from '../../infra/effect';
import { OneTimeTokenRepository } from './one-time-token.repository';
import { SESSION_RETENTION_DAYS } from './session-policy';
import { SessionRepository } from './session.repository';

export class SessionCleanup extends Context.Service<SessionCleanup>()(
  '@app/api/SessionCleanup',
  {
    make: Effect.gen(function* () {
      const db = yield* TenantDbService;
      const logger = yield* LoggerService;
      const sessions = new SessionRepository();
      const tokens = new OneTimeTokenRepository();

      const run = Effect.fn('SessionCleanup.run')(
        function* (): Effect.fn.Return<void, ServiceError> {
          const removed = yield* db.runGlobalEffect((tx) =>
            Effect.gen(function* () {
              return {
                sessions: yield* dbEffect(() =>
                  sessions.deleteEnded(tx, SESSION_RETENTION_DAYS),
                ),
                links: yield* dbEffect(() => tokens.deleteExpired(tx)),
              };
            }),
          );
          logger.info(removed, 'Expired sessions and links removed');
        },
      );

      return { run };
    }),
  },
) {
  static readonly layer = Layer.effect(this, this.make);
}
