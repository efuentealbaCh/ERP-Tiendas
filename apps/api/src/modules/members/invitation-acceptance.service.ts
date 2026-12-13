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
import { Context, Effect, Layer } from 'effect';
import { apiError, apiTry } from '../../http/api-error';
import {
  LoggerService,
  PasswordHasherService,
  TenantDbService,
} from '../../infra/context';
import { dbEffect, onUniqueViolation } from '../../infra/database/errors';
import type { Tx } from '../../infra/database/tenant-db';
import type { ServiceError } from '../../infra/effect';
import { AuditService } from '../audit/audit.service';
import { AccountRepository, type Account } from '../auth/account.repository';
import { AuthService, invalidCredentials } from '../auth/auth.service';
import { assertStrongPassword } from '../auth/password';
import { BusinessRepository } from '../businesses/business.repository';
import { StoreRepository } from '../stores/store.repository';
import { InvitationRepository, type Invitation } from './invitation.repository';
import { invitationUnavailable } from './invitation-issuer';
import { invitationNotFound, parseInvitationToken } from './invitation-token';
import { MembershipsService } from './memberships.service';

function nameRequired() {
  return apiError(400, 'VALIDATION_FAILED', 'Revisa los datos enviados.', {
    fields: [{ path: 'name', message: 'Es obligatorio.' }],
  });
}

/** Cómo entra la persona: con la cuenta que ya tiene o con una nueva. */
type Identity =
  | { readonly existing: Account; readonly passwordHash: string }
  | { readonly name: string; readonly passwordHash: string };

export class InvitationAcceptanceService extends Context.Service<InvitationAcceptanceService>()(
  '@app/api/InvitationAcceptanceService',
  {
    make: Effect.gen(function* () {
      const db = yield* TenantDbService;
      const memberships = yield* MembershipsService;
      const hasher = yield* PasswordHasherService;
      const audit = yield* AuditService;
      const auth = yield* AuthService;
      const logger = yield* LoggerService;
      const invitations = new InvitationRepository();
      const businesses = new BusinessRepository();
      const stores = new StoreRepository();
      const accounts = new AccountRepository();

      const requirePending = Effect.fnUntraced(function* (
        tx: Tx,
        businessId: string,
        secretHash: Buffer,
        options?: { lock: boolean },
      ): Effect.fn.Return<Invitation, ServiceError> {
        const invitation = yield* dbEffect(() =>
          invitations.findByTokenHash(tx, businessId, secretHash, options),
        );
        if (!invitation) return yield* invitationNotFound();
        if (invitation.status !== 'pending') {
          return yield* invitationUnavailable(invitation.status);
        }
        return invitation;
      });

      const assertActiveBusiness = Effect.fnUntraced(function* (
        tx: Tx,
        businessId: string,
      ) {
        const business = yield* dbEffect(() => businesses.find(tx, businessId));
        if (business?.status !== 'active') {
          return yield* apiError(
            403,
            'BUSINESS_SUSPENDED',
            'El negocio está suspendido: por ahora nadie puede sumarse.',
          );
        }
      });

      /** Falla si la clave no sirve para esa cuenta o es débil. */
      const identify = Effect.fnUntraced(function* (
        {
          email,
          account,
          passwordHash: stored,
        }: {
          email: string;
          account: Account | null;
          passwordHash: string | null;
        },
        { name, password }: AcceptInvitationRequest,
      ): Effect.fn.Return<Identity, ServiceError> {
        if (account) {
          // Una cuenta desactivada se rechaza igual que una clave equivocada.
          const matches = yield* Effect.promise(() =>
            hasher.verify(account.active ? stored : null, password),
          );
          if (!matches || stored === null) return yield* invalidCredentials();
          return { existing: account, passwordHash: stored };
        }
        if (!name) return yield* nameRequired();
        yield* apiTry(() => assertStrongPassword(password, { email, name }));
        const passwordHash = yield* Effect.promise(() => hasher.hash(password));
        return { name, passwordHash };
      });

      /** La cuenta que se une, comprobada de nuevo o creada aquí. */
      const resolveAccount = Effect.fnUntraced(function* (
        tx: Tx,
        { email }: Invitation,
        identity: Identity,
      ): Effect.fn.Return<Account, ServiceError> {
        if ('existing' in identity) {
          const { existing } = identity;
          const current = yield* dbEffect(() =>
            accounts.lock(tx, existing.id, 'share'),
          );
          // La clave pudo cambiar mientras se comprobaba.
          if (
            !current?.active ||
            (yield* dbEffect(() =>
              accounts.findPasswordHash(tx, current.id),
            )) !== identity.passwordHash
          ) {
            return yield* invalidCredentials();
          }
          return current;
        }
        // Si se creó mientras tanto, ahora hace falta su clave.
        return yield* dbEffect(() =>
          accounts.createVerified(tx, { email, ...identity }),
        ).pipe(onUniqueViolation('users_email_key', invalidCredentials));
      });

      /**
       * Falla con 404 `INVITATION_NOT_FOUND` o 410 `INVITATION_UNAVAILABLE`.
       */
      const preview = Effect.fn('InvitationAcceptanceService.preview')(
        function* (
          token: string,
        ): Effect.fn.Return<InvitationPreviewResponse, ServiceError> {
          const { businessId, secretHash } = yield* apiTry(() =>
            parseInvitationToken(token),
          );
          return yield* db.runEffect(businessId, (tx) =>
            Effect.gen(function* () {
              const invitation = yield* requirePending(
                tx,
                businessId,
                secretHash,
              );
              const business = (yield* dbEffect(() =>
                businesses.find(tx, businessId),
              ))!;
              const names =
                invitation.storeIds.length === 0
                  ? []
                  : (yield* dbEffect(() => stores.list(tx, businessId)))
                      .filter(({ id }) => invitation.storeIds.includes(id))
                      .map(({ name }) => name);
              const account = yield* dbEffect(() =>
                accounts.findByEmail(tx, invitation.email),
              );
              return {
                businessName: business.name,
                email: invitation.email,
                roles: invitation.roles,
                storeNames: names,
                accountExists: account !== null,
                expiresAt: invitation.expiresAt.toISOString(),
              };
            }),
          );
        },
      );

      /**
       * Con cuenta nueva la crea con su clave; con una existente exige su clave
       * y no le cambia nada. Deja a la persona con la sesión de Better Auth
       * iniciada: devuelve sus cookies, que se envían tal cual. Falla con
       * 404 `INVITATION_NOT_FOUND`, 410 `INVITATION_UNAVAILABLE`, 403
       * `BUSINESS_SUSPENDED`, 401 `INVALID_CREDENTIALS`, 400 `WEAK_PASSWORD` o
       * `VALIDATION_FAILED`, o 409 `ALREADY_MEMBER`.
       */
      const accept = Effect.fn('InvitationAcceptanceService.accept')(function* (
        request: AcceptInvitationRequest,
        headers: Headers,
        requestId: string,
      ): Effect.fn.Return<
        { me: MeResponse; cookies: readonly string[] },
        ServiceError
      > {
        const { businessId, secretHash } = yield* apiTry(() =>
          parseInvitationToken(request.token),
        );
        const found = yield* db.runEffect(businessId, (tx) =>
          Effect.gen(function* () {
            const invitation = yield* requirePending(
              tx,
              businessId,
              secretHash,
            );
            yield* assertActiveBusiness(tx, businessId);
            const account = yield* dbEffect(() =>
              accounts.findByEmail(tx, invitation.email),
            );
            const passwordHash = account
              ? yield* dbEffect(() => accounts.findPasswordHash(tx, account.id))
              : null;
            return { email: invitation.email, account, passwordHash };
          }),
        );
        // Fuera de la transacción: el hash tarda y no debe retener una
        // conexión.
        const identity = yield* identify(found, request);

        const joined = yield* db.runEffect(businessId, (tx) =>
          Effect.gen(function* () {
            // El mismo orden que las escrituras del negocio: primero su fila.
            yield* dbEffect(() => businesses.lock(tx, businessId));
            const invitation = yield* requirePending(
              tx,
              businessId,
              secretHash,
              { lock: true },
            );
            yield* assertActiveBusiness(tx, businessId);
            const account = yield* resolveAccount(tx, invitation, identity);
            const membership = yield* memberships.join(
              tx,
              businessId,
              account.id,
              invitation,
            );
            const accepted = yield* dbEffect(() =>
              invitations.accept(tx, businessId, invitation.id, account.id),
            );
            if (!accepted) return yield* invitationUnavailable('expired');
            yield* audit.record(tx, {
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
            return account;
          }),
        );
        logger.info(
          { requestId, userId: joined.id, businessId },
          'Invitation accepted',
        );
        // Ya confirmado: Better Auth abre la sesión en otra conexión.
        const cookies = yield* auth.signIn(
          { email: joined.email, password: request.password },
          headers,
        );
        return { me: yield* auth.describe(joined), cookies };
      });

      return { preview, accept };
    }),
  },
) {
  static readonly layer = Layer.effect(this, this.make);
}
