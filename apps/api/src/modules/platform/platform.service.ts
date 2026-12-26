/**
 * Lo que hace el operador (diseño de la fase 1, secciones 7.1 y 9.2): dar de alta
 * negocios, suspenderlos, reactivarlos e invitar a un dueño. Va con
 * `PlatformDb`: no lee datos de un negocio, solo su ficha y quién es su dueño.
 * Cada cambio se audita en su transacción como «Plataforma».
 */
import {
  PAGE_LIMIT_DEFAULT,
  type BusinessStatus,
  type CreateBusinessRequest,
  type CreateBusinessResponse,
  type InviteOwnerResponse,
  type Page,
  type PlatformBusinessDto,
  type PlatformBusinessQuery,
} from '@app/types';
import { normalizeRut } from '@app/utils';
import { Context, Effect, Layer } from 'effect';
import { apiError } from '../../http/api-error';
import { PlatformDbService } from '../../infra/context';
import { dbEffect } from '../../infra/database/errors';
import type { Tx } from '../../infra/database/tenant-db';
import type { ServiceError } from '../../infra/effect';
import { cursorPosition } from '../../http/cursor';
import {
  decodeInstantCursor,
  encodeInstantCursor,
} from '../../http/instant-cursor';
import { AuditService, type AuditEntry } from '../audit/audit.service';
import { BusinessRepository } from '../businesses/business.repository';
import { businessNotFound } from '../businesses/errors';
import { InvitationRepository } from '../members/invitation.repository';
import { InvitationIssuer } from '../members/invitation-issuer';
import { MembershipRepository } from '../members/membership.repository';
import {
  PlatformBusinessRepository,
  type PlatformBusiness,
} from './platform-business.repository';

/** Así ve el negocio a quien lo administra desde la plataforma. */
export const PLATFORM_NAME = 'Plataforma';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Falla con 404 `BUSINESS_NOT_FOUND` si no tiene forma de id. */
function parseBusinessId(value: string) {
  const id = value.toLowerCase();
  return UUID.test(id) ? Effect.succeed(id) : Effect.fail(businessNotFound());
}

export function platformActor(operatorId: string | null): AuditEntry['actor'] {
  return { kind: 'platform', userId: operatorId, name: PLATFORM_NAME };
}

const STATUS_CHANGES = {
  suspend: { from: 'active', to: 'suspended', action: 'business.suspended' },
  reactivate: {
    from: 'suspended',
    to: 'active',
    action: 'business.reactivated',
  },
} as const satisfies Record<
  string,
  { from: BusinessStatus; to: BusinessStatus; action: string }
>;

export class PlatformService extends Context.Service<PlatformService>()(
  '@app/api/PlatformService',
  {
    make: Effect.gen(function* () {
      const db = yield* PlatformDbService;
      const issuer = yield* InvitationIssuer;
      const audit = yield* AuditService;
      const businesses = new PlatformBusinessRepository();
      const businessRows = new BusinessRepository();
      const invitations = new InvitationRepository();
      const memberships = new MembershipRepository();

      /** Agrega a cada negocio la situación de su dueño, con dos consultas. */
      const describe = Effect.fnUntraced(function* (
        tx: Tx,
        rows: readonly PlatformBusiness[],
      ): Effect.fn.Return<PlatformBusinessDto[], ServiceError> {
        const ids = rows.map(({ id }) => id);
        const owners = yield* dbEffect(() =>
          memberships.listActiveOwners(tx, ids),
        );
        const open = yield* dbEffect(() =>
          invitations.listOpenOwnerInvitations(tx, ids),
        );

        return rows.map(({ id, name, rut, status, createdAt }) => {
          const active = owners.find((owner) => owner.businessId === id);
          const invitation = open.find((item) => item.businessId === id);
          let owner: PlatformBusinessDto['owner'] = {
            state: 'none',
            email: null,
            name: null,
          };
          if (active) {
            owner = { state: 'active', email: active.email, name: active.name };
          } else if (invitation) {
            owner = {
              state: invitation.expired ? 'invitation_expired' : 'invited',
              email: invitation.email,
              name: null,
            };
          }
          return {
            id,
            name,
            rut,
            status,
            createdAt: createdAt.toISOString(),
            owner,
          };
        });
      });

      const requireDto = Effect.fnUntraced(function* (
        tx: Tx,
        businessId: string,
      ): Effect.fn.Return<PlatformBusinessDto, ServiceError> {
        const business = yield* dbEffect(() => businesses.find(tx, businessId));
        if (!business) return yield* businessNotFound();
        const [dto] = yield* describe(tx, [business]);
        return dto!;
      });

      /** Falla con 400 `VALIDATION_FAILED` si el cursor no es válido. */
      const list = Effect.fn('PlatformService.list')(function* (
        query: PlatformBusinessQuery,
      ): Effect.fn.Return<Page<PlatformBusinessDto>, ServiceError> {
        const { cursor, limit = PAGE_LIMIT_DEFAULT, status, q } = query;
        const after = yield* cursorPosition(cursor, decodeInstantCursor);
        return yield* db.runEffect((tx) =>
          Effect.gen(function* () {
            const rows = yield* dbEffect(() =>
              businesses.list(tx, {
                status,
                q,
                after,
                // Una de más dice si hay otra página.
                limit: limit + 1,
              }),
            );
            const page = rows.slice(0, limit);
            const last = page.at(-1);
            return {
              items: yield* describe(tx, page),
              nextCursor:
                rows.length > limit && last
                  ? encodeInstantCursor({ at: last.cursorAt, id: last.id })
                  : null,
            };
          }),
        );
      });

      /** Falla con 404 `BUSINESS_NOT_FOUND`. */
      const get = Effect.fn('PlatformService.get')(function* (
        businessId: string,
      ): Effect.fn.Return<PlatformBusinessDto, ServiceError> {
        const id = yield* parseBusinessId(businessId);
        return yield* db.runEffect((tx) => requireDto(tx, id));
      });

      /**
       * Crea el negocio, sin locales ni módulos, y la invitación de su dueño. El
       * correo se encola después del `COMMIT`. Falla con 400 `INVALID_RUT`.
       *
       * @param operatorId Quien lo crea: queda como autor de la invitación.
       */
      const createBusiness = Effect.fn('PlatformService.createBusiness')(
        function* (
          operatorId: string,
          { name, rut, ownerEmail }: CreateBusinessRequest,
          requestId: string | null,
        ): Effect.fn.Return<CreateBusinessResponse, ServiceError> {
          const normalized = rut ? normalizeRut(rut) : null;
          if (rut && !normalized) {
            return yield* apiError(400, 'INVALID_RUT', 'El RUT no es válido.');
          }
          const actor = platformActor(operatorId);

          const created = yield* db.runEffect((tx) =>
            Effect.gen(function* () {
              const business = yield* dbEffect(() =>
                businesses.insert(tx, {
                  name,
                  rut: normalized,
                  createdByUserId: operatorId,
                }),
              );
              yield* audit.record(tx, {
                businessId: business.id,
                actor,
                action: 'business.created',
                entity: 'business',
                entityId: business.id,
                after: { ...business },
                requestId,
              });
              const issued = yield* issuer.create(
                tx,
                { businessId: business.id, actor, requestId },
                {
                  email: ownerEmail,
                  roles: ['owner'],
                  storeIds: [],
                  invitedByUserId: operatorId,
                  invitedByName: PLATFORM_NAME,
                },
              );
              return {
                issued,
                business: yield* requireDto(tx, business.id),
              };
            }),
          );
          const delivery = yield* issuer.deliver(
            created.issued,
            created.business,
            PLATFORM_NAME,
          );
          return { business: created.business, delivery };
        },
      );

      /**
       * Suspender deja el negocio en solo lectura y exige un motivo. Falla con
       * 400 `REASON_REQUIRED`, 404 `BUSINESS_NOT_FOUND` o 409
       * `INVALID_TRANSITION`.
       */
      const changeStatus = Effect.fn('PlatformService.changeStatus')(function* (
        operatorId: string,
        businessId: string,
        change: keyof typeof STATUS_CHANGES,
        reason: string | undefined,
        requestId: string,
      ): Effect.fn.Return<PlatformBusinessDto, ServiceError> {
        if (change === 'suspend' && !reason) {
          return yield* apiError(400, 'REASON_REQUIRED', 'Indica el motivo.');
        }
        const id = yield* parseBusinessId(businessId);
        const { from, to, action } = STATUS_CHANGES[change];

        return yield* db.runEffect((tx) =>
          Effect.gen(function* () {
            const moved = yield* dbEffect(() =>
              businesses.changeStatus(tx, id, from, to),
            );
            if (!moved) {
              if (!(yield* dbEffect(() => businesses.find(tx, id)))) {
                return yield* businessNotFound();
              }
              return yield* apiError(
                409,
                'INVALID_TRANSITION',
                change === 'suspend'
                  ? 'El negocio ya está suspendido.'
                  : 'El negocio ya está activo.',
              );
            }
            yield* audit.record(tx, {
              businessId: id,
              actor: platformActor(operatorId),
              action,
              entity: 'business',
              entityId: id,
              before: { status: from },
              after: { status: to },
              reason: reason || null,
              requestId,
            });
            return yield* requireDto(tx, id);
          }),
        );
      });

      /**
       * Invita a un dueño. Si ya hay una invitación de dueño abierta para ese
       * correo, la reenvía con un token nuevo. Falla con 404
       * `BUSINESS_NOT_FOUND` o 409 `ALREADY_MEMBER` (ya es dueño activo) o
       * `INVITATION_PENDING` sin su id: hay una invitación abierta de otro rol,
       * que la plataforma no puede ver.
       */
      const inviteOwner = Effect.fn('PlatformService.inviteOwner')(function* (
        operatorId: string,
        businessId: string,
        email: string,
        requestId: string,
      ): Effect.fn.Return<InviteOwnerResponse, ServiceError> {
        const id = yield* parseBusinessId(businessId);
        const actor = platformActor(operatorId);

        const sent = yield* db.runEffect((tx) =>
          Effect.gen(function* () {
            // La misma fila que bloquean las escrituras del negocio.
            yield* dbEffect(() => businessRows.lock(tx, id));
            const business = yield* dbEffect(() => businesses.find(tx, id));
            if (!business) return yield* businessNotFound();
            const owners = yield* dbEffect(() =>
              memberships.listActiveOwners(tx, [id]),
            );
            if (owners.some((owner) => owner.email === email)) {
              return yield* apiError(
                409,
                'ALREADY_MEMBER',
                'Esa persona ya es dueña del negocio.',
              );
            }
            const issue = { businessId: id, actor, requestId };
            const open = yield* dbEffect(() =>
              invitations.findOpenByEmail(tx, id, email),
            );
            const issued = open
              ? yield* issuer.resend(tx, issue, open)
              : yield* issuer.create(tx, issue, {
                  email,
                  roles: ['owner'],
                  storeIds: [],
                  invitedByUserId: operatorId,
                  invitedByName: PLATFORM_NAME,
                });
            return { issued, business };
          }),
        );
        const delivery = yield* issuer.deliver(
          sent.issued,
          sent.business,
          PLATFORM_NAME,
        );
        const { invitation } = sent.issued;
        return {
          invitationId: invitation.id,
          expiresAt: invitation.expiresAt.toISOString(),
          delivery,
        };
      });

      return { list, get, createBusiness, changeStatus, inviteOwner };
    }),
  },
) {
  static readonly layer = Layer.effect(this, this.make);
}
