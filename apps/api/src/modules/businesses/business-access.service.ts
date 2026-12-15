/**
 * Quién puede hacer qué en un negocio (diseño de la fase 1, secciones 7.4 y 8).
 * `authorize` corre en cada solicitud con política `business`; `write` lo
 * repite dentro de la transacción de cada cambio.
 *
 * Orden: membresía (404 antes que cualquier 403), negocio suspendido, local,
 * cuenta, módulo y rol.
 *
 * Con un cajero activo (D5), cada solicitud comprueba además que quien abrió la
 * sesión siga siendo miembro activo del negocio: si no, el negocio no existe.
 */
import type { ActingMember, MembershipSummary, Role } from '@app/types';
import { can } from '@app/utils';
import { Context, Effect, Layer } from 'effect';
import { apiError } from '../../http/api-error';
import type {
  ActingScope,
  BusinessContext,
  BusinessTarget,
  SessionIdentity,
} from '../../http/routes';
import { TenantDbService } from '../../infra/context';
import { dbEffect } from '../../infra/database/errors';
import type { Tx } from '../../infra/database/tenant-db';
import type { ServiceError } from '../../infra/effect';
import { AccountRepository } from '../auth/account.repository';
import { MembershipsService } from '../members/memberships.service';
import { StoreRepository } from '../stores/store.repository';
import { BusinessModuleRepository } from './business-module.repository';
import { BusinessRepository } from './business.repository';
import { businessNotFound, storeNotFound } from './errors';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** @returns El id en minúsculas, o `null` si no es un UUID. */
function parseId(value: string): string | null {
  const id = value.toLowerCase();
  return UUID.test(id) ? id : null;
}

/** Sin locales asignados, la persona llega a todos. */
const reaches = (storeIds: readonly string[], storeId: string) =>
  storeIds.length === 0 || storeIds.includes(storeId);

function cashierSwitchRequired() {
  return apiError(
    403,
    'CASHIER_SWITCH_REQUIRED',
    'Un cajero debe ingresar con su PIN para continuar.',
  );
}

/** Cómo describir a la sesión que tiene un cajero activo. */
export interface CashierView {
  readonly acting: ActingMember;
  /** Solo el negocio y el local del dispositivo, con los roles del cajero. */
  readonly memberships: MembershipSummary[];
}

interface EffectiveMember {
  readonly userId: string;
  readonly actorName: string;
  readonly membershipId: string;
  readonly roles: readonly Role[];
  readonly storeIds: readonly string[];
  readonly membershipStoreIds: readonly string[];
}

export class BusinessAccessService extends Context.Service<BusinessAccessService>()(
  '@app/api/BusinessAccessService',
  {
    make: Effect.gen(function* () {
      const db = yield* TenantDbService;
      const memberships = yield* MembershipsService;
      const businesses = new BusinessRepository();
      const modules = new BusinessModuleRepository();
      const stores = new StoreRepository();
      const accounts = new AccountRepository();

      /** El cajero limitado al local del dispositivo, o `null` si no sirve. */
      const resolveCashier = Effect.fnUntraced(function* (
        tx: Tx,
        { businessId, storeId, membershipId, voided }: ActingScope,
      ): Effect.fn.Return<EffectiveMember | null, ServiceError> {
        if (voided) return null;
        const membership = yield* memberships.findById(
          tx,
          businessId,
          membershipId,
        );
        if (!membership || !reaches(membership.storeIds, storeId)) return null;
        const account = yield* dbEffect(() =>
          accounts.findById(tx, membership.userId),
        );
        const store = yield* dbEffect(() =>
          stores.find(tx, businessId, storeId),
        );
        if (!account?.active || !store?.active) return null;
        return {
          ...membership,
          actorName: account.name,
          storeIds: [storeId],
          membershipStoreIds: membership.storeIds,
        };
      });

      /**
       * Con un cajero activo es el cajero, salvo en las rutas para cambiarlo:
       * ahí es quien abrió la sesión, sin ningún permiso y atado al local del
       * dispositivo, aunque el cajero ya no sirva.
       */
      const effectiveMember = Effect.fnUntraced(function* (
        tx: Tx,
        session: SessionIdentity,
        { businessId, requirement }: BusinessTarget,
      ): Effect.fn.Return<EffectiveMember, ServiceError> {
        const { acting } = session;
        // Quien abrió la sesión debe seguir en el negocio, con cajero o sin él.
        const opener = yield* memberships.findByUser(
          tx,
          businessId,
          session.userId,
        );
        if (!opener) return yield* businessNotFound();
        const own = {
          ...opener,
          actorName: session.name,
          membershipStoreIds: opener.storeIds,
        };
        if (!acting) return own;
        if (requirement.cashierSwitch) {
          // Una lista vacía significa todos los locales: no se puede devolver
          // `[]`.
          if (!reaches(opener.storeIds, acting.storeId)) {
            return yield* storeNotFound();
          }
          return { ...own, roles: [], storeIds: [acting.storeId] };
        }
        const cashier = yield* resolveCashier(tx, acting);
        // No se vuelve a los permisos de quien abrió la sesión.
        if (!cashier) return yield* cashierSwitchRequired();
        return cashier;
      });

      const evaluate = Effect.fnUntraced(function* (
        tx: Tx,
        session: SessionIdentity,
        target: BusinessTarget,
      ): Effect.fn.Return<BusinessContext, ServiceError> {
        const { businessId, storeId, writes, requirement } = target;
        const { acting } = session;
        const member = yield* effectiveMember(tx, session, target);

        const business = yield* dbEffect(() => businesses.find(tx, businessId));
        if (!business) return yield* businessNotFound();
        // Cambiar de cajero no cambia datos del negocio: solo la sesión y el PIN.
        if (
          writes &&
          business.status === 'suspended' &&
          !requirement.cashierSwitch
        ) {
          return yield* apiError(
            403,
            'BUSINESS_SUSPENDED',
            'El negocio está suspendido: solo puedes consultar.',
          );
        }

        if (requirement.store) {
          const store =
            storeId && reaches(member.storeIds, storeId)
              ? yield* dbEffect(() => stores.find(tx, businessId, storeId))
              : null;
          if (!store) return yield* storeNotFound();
          // Un local desactivado tampoco recibe cajeros: queda cerrar sesión.
          const needsActive =
            requirement.cashierSwitch ||
            (writes && !requirement.allowInactiveStore);
          if (needsActive && !store.active) {
            return yield* apiError(
              409,
              'STORE_INACTIVE',
              'El local está desactivado.',
            );
          }
        }

        if (requirement.account && acting) {
          return yield* apiError(
            403,
            'ACCOUNT_REQUIRED',
            'Esta acción necesita que ingreses con tu cuenta.',
          );
        }
        const { module, action } = requirement;
        if (
          module &&
          !(yield* dbEffect(() => modules.isEnabled(tx, businessId, module)))
        ) {
          return yield* apiError(
            403,
            'MODULE_DISABLED',
            'Tu negocio no tiene activado este módulo.',
            { module },
          );
        }
        if (action && !can(member.roles, action)) {
          return yield* apiError(
            403,
            'FORBIDDEN_ROLE',
            'Tu rol no permite hacer esta acción.',
          );
        }

        return {
          ...member,
          session,
          target,
          businessId,
          storeId,
          acting: acting !== null,
        };
      });

      /**
       * Falla con 404 `BUSINESS_NOT_FOUND` o `STORE_NOT_FOUND`, 403
       * `BUSINESS_SUSPENDED`, `CASHIER_SWITCH_REQUIRED`, `ACCOUNT_REQUIRED`,
       * `MODULE_DISABLED` o `FORBIDDEN_ROLE`, o 409 `STORE_INACTIVE`.
       *
       * @param target Con los ids tal como llegaron en la ruta.
       */
      const authorize = Effect.fn('BusinessAccessService.authorize')(function* (
        session: SessionIdentity,
        target: BusinessTarget,
      ): Effect.fn.Return<BusinessContext, ServiceError> {
        const businessId = parseId(target.businessId);
        // Con un cajero activo, los demás negocios de la sesión no existen.
        if (
          !businessId ||
          (session.acting && session.acting.businessId !== businessId)
        ) {
          return yield* businessNotFound();
        }
        let storeId: string | null = null;
        if (target.storeId !== null) {
          // Un texto que no es un id no llega a la base y no es de ningún local.
          storeId = parseId(target.storeId) ?? '';
        }
        return yield* db.runEffect(businessId, (tx) =>
          evaluate(tx, session, { ...target, businessId, storeId }),
        );
      });

      /**
       * Transacción de una escritura. Bloquea primero la fila del negocio, así
       * los cambios de un negocio ocurren de a uno, y vuelve a comprobar el
       * acceso: el rol, la membresía o el estado pudieron cambiar desde
       * `authorize`. Falla además con lo mismo que `authorize`.
       *
       * @param work Recibe el acceso recién comprobado: es el que se usa y
       * audita. Si falla, se deshace todo.
       */
      const write = <A, E>(
        context: BusinessContext,
        work: (tx: Tx, current: BusinessContext) => Effect.Effect<A, E>,
      ): Effect.Effect<A, E | ServiceError> =>
        db.runEffect(context.businessId, (tx) =>
          Effect.gen(function* () {
            yield* dbEffect(() => businesses.lock(tx, context.businessId));
            const current = yield* evaluate(
              tx,
              context.session,
              context.target,
            );
            return yield* work(tx, current);
          }),
        );

      /**
       * Para `/auth/me`. Si el cajero no sirve, no lleva roles ni negocio; si
       * quien abrió la sesión ya no es miembro, tampoco su nombre.
       */
      const describeCashier = Effect.fn(
        'BusinessAccessService.describeCashier',
      )(function* (
        session: SessionIdentity,
        acting: ActingScope,
      ): Effect.fn.Return<CashierView, ServiceError> {
        const { businessId, storeId, membershipId } = acting;
        const { name, cashier, business } = yield* db.runEffect(
          businessId,
          (tx) =>
            Effect.gen(function* () {
              const nobody = { name: '', cashier: null, business: null };
              if (
                !(yield* memberships.findByUser(tx, businessId, session.userId))
              ) {
                return nobody;
              }
              const cashier = yield* resolveCashier(tx, acting);
              if (cashier) {
                const business = yield* dbEffect(() =>
                  businesses.find(tx, businessId),
                );
                return { name: cashier.actorName, cashier, business };
              }
              const record = yield* memberships.findRecord(
                tx,
                businessId,
                membershipId,
              );
              const account = record
                ? yield* dbEffect(() => accounts.findById(tx, record.userId))
                : null;
              return { ...nobody, name: account?.name ?? '' };
            }),
        );

        const roles = cashier && business ? [...cashier.roles] : [];
        return {
          acting: {
            businessId,
            storeId,
            membershipId,
            name,
            roles,
            storeIds:
              cashier && business ? [...cashier.membershipStoreIds] : [],
            since: acting.since.toISOString(),
            valid: cashier !== null && business !== null,
          },
          memberships:
            cashier && business
              ? [
                  {
                    membershipId,
                    businessId,
                    businessName: business.name,
                    businessStatus: business.status,
                    roles,
                    storeIds: [storeId],
                  },
                ]
              : [],
        };
      });

      return { authorize, write, describeCashier };
    }),
  },
) {
  static readonly layer = Layer.effect(this, this.make);
}
