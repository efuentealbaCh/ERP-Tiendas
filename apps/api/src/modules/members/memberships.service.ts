import type { MembershipSummary } from '@app/types';
import { apiError } from '../../http/api-error';
import type { TenantDb, Tx } from '../../infra/database/tenant-db';
import type {
  ActiveOwner,
  MemberRecord,
  Membership,
  MembershipGrant,
  MembershipRepository,
} from './membership.repository';

export class MembershipsService {
  constructor(
    private readonly db: TenantDb,
    private readonly repository: MembershipRepository,
  ) {}

  /** La membresía activa de una persona, en la transacción del negocio. */
  findByUser(
    tx: Tx,
    businessId: string,
    userId: string,
  ): Promise<Membership | null> {
    return this.repository.findActiveByUser(tx, businessId, userId);
  }

  /** La membresía activa con ese id, en la transacción del negocio. */
  findById(
    tx: Tx,
    businessId: string,
    membershipId: string,
  ): Promise<Membership | null> {
    return this.repository.findActiveById(tx, businessId, membershipId);
  }

  /** La membresía con ese id, activa o no, en la transacción del negocio. */
  findRecord(
    tx: Tx,
    businessId: string,
    membershipId: string,
  ): Promise<MemberRecord | null> {
    return this.repository.findRecord(tx, businessId, membershipId);
  }

  /** Si con ese correo ya hay alguien activo en el negocio. */
  isActiveMember(tx: Tx, businessId: string, email: string): Promise<boolean> {
    return this.repository.hasActiveEmail(tx, businessId, email);
  }

  /**
   * Suma a la persona con los roles y locales de su invitación. Una membresía
   * desactivada se reactiva con ellos.
   *
   * @throws {ApiError} 409 `ALREADY_MEMBER` si ya es miembro activo.
   */
  async join(
    tx: Tx,
    businessId: string,
    userId: string,
    { roles, storeIds }: MembershipGrant,
  ): Promise<MembershipGrant & { readonly membershipId: string }> {
    const current = await this.repository.findAnyByUser(tx, businessId, userId);
    if (current?.active) {
      throw apiError(409, 'ALREADY_MEMBER', 'Ya eres parte de este negocio.');
    }
    const grant = { roles, storeIds };
    if (current) {
      const { membershipId } = current;
      await this.repository.reactivate(tx, businessId, membershipId, grant);
      return { membershipId, ...grant };
    }
    return {
      membershipId: await this.repository.insert(tx, businessId, userId, grant),
      ...grant,
    };
  }

  /** Para la plataforma, en una transacción de `PlatformDb`. */
  activeOwners(tx: Tx, businessIds: readonly string[]): Promise<ActiveOwner[]> {
    return this.repository.listActiveOwners(tx, businessIds);
  }

  /** Los negocios de la persona, para que elija uno. */
  listOwn(userId: string): Promise<MembershipSummary[]> {
    return this.db.runAsUser(userId, (tx) =>
      this.repository.listOwn(tx, userId),
    );
  }
}
