/**
 * Limpieza diaria de sesiones y enlaces vencidos (diseño de la fase 1, sección
 * 6.2). Repetirla no cambia nada.
 */
import type { TenantDb } from '../../infra/database/tenant-db';
import type { Logger } from '../../infra/logger/logger';
import type { OneTimeTokenRepository } from './one-time-token.repository';
import { SESSION_RETENTION_DAYS } from './session-policy';
import type { SessionRepository } from './session.repository';

export class SessionCleanup {
  constructor(
    private readonly db: TenantDb,
    private readonly sessions: Pick<SessionRepository, 'deleteEnded'>,
    private readonly tokens: Pick<OneTimeTokenRepository, 'deleteExpired'>,
    private readonly logger: Logger,
  ) {}

  async run(): Promise<void> {
    const removed = await this.db.runGlobal(async (tx) => ({
      sessions: await this.sessions.deleteEnded(tx, SESSION_RETENTION_DAYS),
      links: await this.tokens.deleteExpired(tx),
    }));
    this.logger.info(removed, 'Expired sessions and links removed');
  }
}
