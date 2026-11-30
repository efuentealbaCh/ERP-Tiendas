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
import { apiError } from '../../http/api-error';
import type {
  ActingScope,
  BusinessContext,
  BusinessTarget,
  SessionIdentity,
} from '../../http/routes';
import type { TenantDb, Tx } from '../../infra/database/tenant-db';
import type { AccountRepository } from '../auth/account.repository';
import type { MembershipsService } from '../members/memberships.service';
import type { StoreRepository } from '../stores/store.repository';
import type { BusinessModuleRepository } from './business-module.repository';
import type { BusinessRepository } from './business.repository';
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
}

export interface BusinessAccessDependencies {
  readonly db: TenantDb;
  readonly businesses: Pick<BusinessRepository, 'find' | 'lock'>;
  readonly modules: Pick<BusinessModuleRepository, 'isEnabled'>;
  readonly memberships: Pick<
    MembershipsService,
    'findByUser' | 'findById' | 'findRecord'
  >;
  readonly stores: Pick<StoreRepository, 'find'>;
  readonly accounts: Pick<AccountRepository, 'findById'>;
}

export class BusinessAccessService {
  constructor(private readonly deps: BusinessAccessDependencies) {}

  /**
   * @param target Con los ids tal como llegaron en la ruta.
   * @throws {ApiError} 404 `BUSINESS_NOT_FOUND` o `STORE_NOT_FOUND`, 403
   * `BUSINESS_SUSPENDED`, `CASHIER_SWITCH_REQUIRED`, `ACCOUNT_REQUIRED`,
   * `MODULE_DISABLED` o `FORBIDDEN_ROLE`, o 409 `STORE_INACTIVE`.
   */
  async authorize(
    session: SessionIdentity,
    target: BusinessTarget,
  ): Promise<BusinessContext> {
    const businessId = parseId(target.businessId);
    // Con un cajero activo, los demás negocios de la sesión no existen.
    if (
      !businessId ||
      (session.acting && session.acting.businessId !== businessId)
    ) {
      throw businessNotFound();
    }
    let storeId: string | null = null;
    if (target.storeId !== null) {
      // Un texto que no es un id no llega a la base y no es de ningún local.
      storeId = parseId(target.storeId) ?? '';
    }
    return this.deps.db.run(businessId, (tx) =>
      this.evaluate(tx, session, { ...target, businessId, storeId }),
    );
  }

  /**
   * Transacción de una escritura. Bloquea primero la fila del negocio, así los
   * cambios de un negocio ocurren de a uno, y vuelve a comprobar el acceso: el
   * rol, la membresía o el estado pudieron cambiar desde `authorize`.
   *
   * @param work Recibe el acceso recién comprobado: es el que se usa y audita.
   * @throws {ApiError} Lo mismo que `authorize`.
   */
  async write<T>(
    context: BusinessContext,
    work: (tx: Tx, current: BusinessContext) => Promise<T>,
  ): Promise<T> {
    const { db, businesses } = this.deps;
    return db.run(context.businessId, async (tx) => {
      await businesses.lock(tx, context.businessId);
      return work(tx, await this.evaluate(tx, context.session, context.target));
    });
  }

  /**
   * Para `/auth/me`. Si el cajero no sirve, no lleva roles ni negocio; si quien
   * abrió la sesión ya no es miembro, tampoco su nombre.
   */
  async describeCashier(
    session: SessionIdentity,
    acting: ActingScope,
  ): Promise<CashierView> {
    const { db, memberships, accounts, businesses } = this.deps;
    const { businessId, storeId, membershipId } = acting;
    const found = await db.run(businessId, async (tx) => {
      const nobody = { name: '', cashier: null, business: null };
      if (!(await memberships.findByUser(tx, businessId, session.userId))) {
        return nobody;
      }
      const cashier = await this.resolveCashier(tx, acting);
      if (cashier) {
        const business = await businesses.find(tx, businessId);
        return { name: cashier.actorName, cashier, business };
      }
      const record = await memberships.findRecord(tx, businessId, membershipId);
      const account = record
        ? await accounts.findById(tx, record.userId)
        : null;
      return { ...nobody, name: account?.name ?? '' };
    });

    const { name, cashier, business } = found;
    const roles = cashier && business ? [...cashier.roles] : [];
    return {
      acting: {
        businessId,
        storeId,
        membershipId,
        name,
        roles,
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
  }

  private async evaluate(
    tx: Tx,
    session: SessionIdentity,
    target: BusinessTarget,
  ): Promise<BusinessContext> {
    const { businesses, modules, stores } = this.deps;
    const { businessId, storeId, writes, requirement } = target;
    const { acting } = session;
    const member = await this.effectiveMember(tx, session, target);

    const business = await businesses.find(tx, businessId);
    if (!business) throw businessNotFound();
    // Cambiar de cajero no cambia datos del negocio: solo la sesión y el PIN.
    if (
      writes &&
      business.status === 'suspended' &&
      !requirement.cashierSwitch
    ) {
      throw apiError(
        403,
        'BUSINESS_SUSPENDED',
        'El negocio está suspendido: solo puedes consultar.',
      );
    }

    if (requirement.store) {
      const store =
        storeId && reaches(member.storeIds, storeId)
          ? await stores.find(tx, businessId, storeId)
          : null;
      if (!store) throw storeNotFound();
      // Un local desactivado tampoco recibe cajeros: queda cerrar sesión.
      const needsActive =
        requirement.cashierSwitch ||
        (writes && !requirement.allowInactiveStore);
      if (needsActive && !store.active) {
        throw apiError(409, 'STORE_INACTIVE', 'El local está desactivado.');
      }
    }

    if (requirement.account && acting) {
      throw apiError(
        403,
        'ACCOUNT_REQUIRED',
        'Esta acción necesita que ingreses con tu cuenta.',
      );
    }
    if (
      requirement.module &&
      !(await modules.isEnabled(tx, businessId, requirement.module))
    ) {
      throw apiError(
        403,
        'MODULE_DISABLED',
        'Tu negocio no tiene activado este módulo.',
        { module: requirement.module },
      );
    }
    if (requirement.action && !can(member.roles, requirement.action)) {
      throw apiError(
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
  }

  /**
   * Con un cajero activo es el cajero, salvo en las rutas para cambiarlo: ahí es
   * quien abrió la sesión, sin ningún permiso y atado al local del dispositivo,
   * aunque el cajero ya no sirva.
   */
  private async effectiveMember(
    tx: Tx,
    session: SessionIdentity,
    { businessId, requirement }: BusinessTarget,
  ): Promise<EffectiveMember> {
    const { acting } = session;
    // Quien abrió la sesión debe seguir en el negocio, con cajero o sin él.
    const opener = await this.deps.memberships.findByUser(
      tx,
      businessId,
      session.userId,
    );
    if (!opener) throw businessNotFound();
    const own = { ...opener, actorName: session.name };
    if (!acting) return own;
    if (requirement.cashierSwitch) {
      // Una lista vacía significa todos los locales: no se puede devolver `[]`.
      if (!reaches(opener.storeIds, acting.storeId)) throw storeNotFound();
      return { ...own, roles: [], storeIds: [acting.storeId] };
    }
    const cashier = await this.resolveCashier(tx, acting);
    // No se vuelve a los permisos de quien abrió la sesión.
    if (!cashier) throw cashierSwitchRequired();
    return cashier;
  }

  /** El cajero limitado al local del dispositivo, o `null` si dejó de servir. */
  private async resolveCashier(
    tx: Tx,
    { businessId, storeId, membershipId, voided }: ActingScope,
  ): Promise<EffectiveMember | null> {
    const { memberships, accounts, stores } = this.deps;
    if (voided) return null;
    const membership = await memberships.findById(tx, businessId, membershipId);
    if (!membership || !reaches(membership.storeIds, storeId)) return null;
    const account = await accounts.findById(tx, membership.userId);
    const store = await stores.find(tx, businessId, storeId);
    if (!account?.active || !store?.active) return null;
    return { ...membership, actorName: account.name, storeIds: [storeId] };
  }
}
