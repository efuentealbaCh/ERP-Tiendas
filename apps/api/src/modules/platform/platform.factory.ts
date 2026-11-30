/** Arma los servicios del operador, para la api y para sus comandos. */
import type { PlatformDb } from '../../infra/database/tenant-db';
import type { EmailSender } from '../../infra/queue/email-queue';
import { AuditRepository } from '../audit/audit.repository';
import { AuditService } from '../audit/audit.service';
import { AccountRepository } from '../auth/account.repository';
import { OneTimeTokenRepository } from '../auth/one-time-token.repository';
import { BusinessRepository } from '../businesses/business.repository';
import { InvitationRepository } from '../members/invitation.repository';
import { InvitationIssuer } from '../members/invitation-issuer';
import { MembershipRepository } from '../members/membership.repository';
import { OperatorsService } from './operators.service';
import { PlatformBusinessRepository } from './platform-business.repository';
import { PlatformService } from './platform.service';

export function createPlatformModule({
  db,
  emails,
  appUrl,
}: {
  readonly db: PlatformDb;
  readonly emails: EmailSender;
  readonly appUrl: string;
}): { platform: PlatformService; operators: OperatorsService } {
  const audit = new AuditService(new AuditRepository());
  const invitations = new InvitationRepository();
  const memberships = new MembershipRepository();
  return {
    platform: new PlatformService({
      db,
      businesses: new PlatformBusinessRepository(),
      businessRows: new BusinessRepository(),
      invitations,
      issuer: new InvitationIssuer(invitations, audit, emails, appUrl),
      memberships: {
        activeOwners: (tx, ids) => memberships.listActiveOwners(tx, ids),
      },
      audit,
    }),
    operators: new OperatorsService({
      db,
      accounts: new AccountRepository(),
      tokens: new OneTimeTokenRepository(),
      audit,
      emails,
      appUrl,
    }),
  };
}
