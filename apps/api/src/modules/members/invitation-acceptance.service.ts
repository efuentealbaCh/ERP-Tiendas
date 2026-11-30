/**
 * Ver y aceptar una invitación (diseño de la fase 1, sección 7.2), sin sesión.
 * El negocio sale del token y todo se busca dentro de él: con otro id no hay
 * nada. Nunca se registran claves, tokens ni correos.
 */
import type {
  AcceptInvitationRequest,
  InvitationPreviewResponse,
  MeResponse,
} from '@app/types';
import { apiError } from '../../http/api-error';
import { isUniqueViolation } from '../../infra/database/errors';
import type { TenantDb, Tx } from '../../infra/database/tenant-db';
import type { Logger } from '../../infra/logger/logger';
import type { AuditService } from '../audit/audit.service';
import type { Account, AccountRepository } from '../auth/account.repository';
import {
  invalidCredentials,
  type AuthService,
  type IssuedSession,
} from '../auth/auth.service';
import { assertStrongPassword, type PasswordHasher } from '../auth/password';
import type { BusinessRepository } from '../businesses/business.repository';
import type { StoreRepository } from '../stores/store.repository';
import type { Invitation, InvitationRepository } from './invitation.repository';
import { invitationUnavailable } from './invitation-issuer';
import { invitationNotFound, parseInvitationToken } from './invitation-token';
import type { MembershipsService } from './memberships.service';

function nameRequired() {
  return apiError(400, 'VALIDATION_FAILED', 'Revisa los datos enviados.', {
    fields: [{ path: 'name', message: 'Es obligatorio.' }],
  });
}

/** Cómo entra la persona: con la cuenta que ya tiene o con una nueva. */
type Identity =
  | { readonly existing: Account }
  | { readonly name: string; readonly passwordHash: string };

export interface InvitationAcceptanceDependencies {
  readonly db: TenantDb;
  readonly invitations: InvitationRepository;
  readonly businesses: Pick<BusinessRepository, 'find' | 'lock'>;
  readonly stores: Pick<StoreRepository, 'list'>;
  readonly accounts: AccountRepository;
  readonly memberships: Pick<MembershipsService, 'join'>;
  readonly hasher: PasswordHasher;
  readonly audit: Pick<AuditService, 'record'>;
  readonly auth: Pick<AuthService, 'openSession' | 'signedIn'>;
  readonly logger: Logger;
}

export class InvitationAcceptanceService {
  constructor(private readonly deps: InvitationAcceptanceDependencies) {}

  /**
   * @throws {ApiError} 404 `INVITATION_NOT_FOUND` o 410
   * `INVITATION_UNAVAILABLE`.
   */
  async preview(token: string): Promise<InvitationPreviewResponse> {
    const { db, businesses, stores, accounts } = this.deps;
    const { businessId, secretHash } = parseInvitationToken(token);
    return db.run(businessId, async (tx) => {
      const invitation = await this.requirePending(tx, businessId, secretHash);
      const business = (await businesses.find(tx, businessId))!;
      const names =
        invitation.storeIds.length === 0
          ? []
          : (await stores.list(tx, businessId))
              .filter(({ id }) => invitation.storeIds.includes(id))
              .map(({ name }) => name);
      return {
        businessName: business.name,
        email: invitation.email,
        roles: invitation.roles,
        storeNames: names,
        accountExists:
          (await accounts.findByEmail(tx, invitation.email)) !== null,
        expiresAt: invitation.expiresAt.toISOString(),
      };
    });
  }

  /**
   * Con cuenta nueva la crea con su clave; con una existente exige su clave y no
   * le cambia nada. Deja a la persona con la sesión iniciada.
   *
   * @throws {ApiError} 404 `INVITATION_NOT_FOUND`, 410
   * `INVITATION_UNAVAILABLE`, 403 `BUSINESS_SUSPENDED`, 401
   * `INVALID_CREDENTIALS`, 400 `WEAK_PASSWORD` o `VALIDATION_FAILED`, o 409
   * `ALREADY_MEMBER`.
   */
  async accept(
    request: AcceptInvitationRequest,
    requestId: string,
  ): Promise<{ me: MeResponse; session: IssuedSession }> {
    const { db, businesses, auth, logger } = this.deps;
    const { businessId, secretHash } = parseInvitationToken(request.token);
    const found = await db.run(businessId, async (tx) => {
      const invitation = await this.requirePending(tx, businessId, secretHash);
      await this.assertActiveBusiness(tx, businessId);
      return {
        email: invitation.email,
        account: await this.deps.accounts.findByEmail(tx, invitation.email),
      };
    });
    // Fuera de la transacción: el hash tarda y no debe retener una conexión.
    const identity = await this.identify(found, request);

    const joined = await db.run(businessId, async (tx) => {
      // El mismo orden que las escrituras del negocio: primero su fila.
      await businesses.lock(tx, businessId);
      const invitation = await this.requirePending(tx, businessId, secretHash, {
        lock: true,
      });
      await this.assertActiveBusiness(tx, businessId);
      const account = await this.resolveAccount(tx, invitation, identity);
      const membership = await this.deps.memberships.join(
        tx,
        businessId,
        account.id,
        invitation,
      );
      if (
        !(await this.deps.invitations.accept(
          tx,
          businessId,
          invitation.id,
          account.id,
        ))
      ) {
        throw invitationUnavailable('expired');
      }
      await this.deps.audit.record(tx, {
        businessId,
        actor: { kind: 'member', userId: account.id, name: account.name },
        action: 'member.joined',
        entity: 'membership',
        entityId: membership.membershipId,
        after: {
          userId: account.id,
          roles: membership.roles,
          storeIds: membership.storeIds,
          active: true,
          invitationId: invitation.id,
        },
        requestId,
      });
      return { account, session: await auth.openSession(tx, account.id) };
    });
    logger.info(
      { requestId, userId: joined.account.id, businessId },
      'Invitation accepted',
    );
    return auth.signedIn(joined.account, joined.session);
  }

  /** @throws {ApiError} Si la clave no sirve para esa cuenta o es débil. */
  private async identify(
    { email, account }: { email: string; account: Account | null },
    { name, password }: AcceptInvitationRequest,
  ): Promise<Identity> {
    const { hasher } = this.deps;
    if (account) {
      // Una cuenta desactivada se rechaza igual que una clave equivocada.
      const matches = await hasher.verify(
        account.active ? account.passwordHash : null,
        password,
      );
      if (!matches) throw invalidCredentials();
      return { existing: account };
    }
    if (!name) throw nameRequired();
    assertStrongPassword(password, { email, name });
    return { name, passwordHash: await hasher.hash(password) };
  }

  /** La cuenta que se une, comprobada de nuevo o creada en la transacción. */
  private async resolveAccount(
    tx: Tx,
    { email }: Invitation,
    identity: Identity,
  ): Promise<Account> {
    const { accounts } = this.deps;
    if ('existing' in identity) {
      const { existing } = identity;
      const current = await accounts.lock(tx, existing.id, 'share');
      // La clave pudo cambiar mientras se comprobaba.
      if (!current?.active || current.passwordHash !== existing.passwordHash) {
        throw invalidCredentials();
      }
      return current;
    }
    try {
      return await accounts.createVerified(tx, { email, ...identity });
    } catch (error) {
      // Se creó mientras tanto: ahora hace falta su clave.
      if (isUniqueViolation(error, 'users_email_key')) {
        throw invalidCredentials();
      }
      throw error;
    }
  }

  private async requirePending(
    tx: Tx,
    businessId: string,
    secretHash: Buffer,
    options?: { lock: boolean },
  ): Promise<Invitation> {
    const invitation = await this.deps.invitations.findByTokenHash(
      tx,
      businessId,
      secretHash,
      options,
    );
    if (!invitation) throw invitationNotFound();
    if (invitation.status !== 'pending') {
      throw invitationUnavailable(invitation.status);
    }
    return invitation;
  }

  private async assertActiveBusiness(
    tx: Tx,
    businessId: string,
  ): Promise<void> {
    const business = await this.deps.businesses.find(tx, businessId);
    if (business?.status !== 'active') {
      throw apiError(
        403,
        'BUSINESS_SUSPENDED',
        'El negocio está suspendido: por ahora nadie puede sumarse.',
      );
    }
  }
}
