/**
 * Quién puede hacer qué en un negocio (diseño de la fase 1, secciones 7.4 y 8).
 * `authorize` corre en cada solicitud con política `business`; `write` lo
 * repite dentro de la transacción de cada cambio.
 *
 * Orden: membresía (404 antes que cualquier 403), negocio suspendido, local,
 * cuenta, módulo y rol.
 */
import type { Role } from '@app/types';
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
  readonly memberships: Pick<MembershipsService, 'findByUser' | 'findById'>;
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

  private async evaluate(
    tx: Tx,
    session: SessionIdentity,
    target: BusinessTarget,
  ): Promise<BusinessContext> {
    const { businesses, modules, stores } = this.deps;
    const { businessId, storeId, writes, requirement } = target;
    const { acting } = session;
    const member = acting
      ? await this.cashier(tx, acting)
      : await this.ownMember(tx, businessId, session);

    const business = await businesses.find(tx, businessId);
    if (!business) throw businessNotFound();
    if (writes && business.status === 'suspended') {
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
      if (writes && !store.active && !requirement.allowInactiveStore) {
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

  private async ownMember(
    tx: Tx,
    businessId: string,
    session: SessionIdentity,
  ): Promise<EffectiveMember> {
    const membership = await this.deps.memberships.findByUser(
      tx,
      businessId,
      session.userId,
    );
    if (!membership) throw businessNotFound();
    return { ...membership, actorName: session.name };
  }

  /**
   * El cajero activo, limitado al local del dispositivo. Si dejó de servir no
   * se vuelve a los permisos de quien abrió la sesión.
   */
  private async cashier(tx: Tx, acting: ActingScope): Promise<EffectiveMember> {
    const { memberships, accounts, stores } = this.deps;
    const { businessId, storeId, membershipId } = acting;
    const membership = await memberships.findById(tx, businessId, membershipId);
    if (!membership || !reaches(membership.storeIds, storeId)) {
      throw cashierSwitchRequired();
    }
    const account = await accounts.findById(tx, membership.userId);
    const store = await stores.find(tx, businessId, storeId);
    if (!account?.active || !store?.active) throw cashierSwitchRequired();
    return { ...membership, actorName: account.name, storeIds: [storeId] };
  }
}
