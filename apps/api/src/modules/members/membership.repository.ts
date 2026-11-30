import type { MembershipSummary, Role } from '@app/types';
import type { Tx } from '../../infra/database/tenant-db';

/** Una membresía activa dentro de su negocio. */
export interface Membership {
  readonly membershipId: string;
  readonly userId: string;
  readonly roles: Role[];
  /** Vacío: todos los locales. */
  readonly storeIds: string[];
}

/** Los roles y locales que una invitación entrega a quien la acepta. */
export interface MembershipGrant {
  readonly roles: readonly Role[];
  /** Vacío: todos los locales. */
  readonly storeIds: readonly string[];
}

/** Una membresía, activa o no, con los datos de su persona. */
export interface MemberRecord extends Membership {
  readonly name: string;
  readonly email: string;
  readonly active: boolean;
  readonly revision: number;
}

export interface ActiveOwner {
  readonly businessId: string;
  readonly email: string;
  readonly name: string;
}

const SELECT_RECORDS = `
  SELECT m.id AS "membershipId", m.user_id AS "userId", u.name, u.email,
         m.roles, m.store_ids AS "storeIds", m.active, m.revision
  FROM memberships m JOIN users u ON u.id = m.user_id
  WHERE m.business_id = $1`;

const SELECT_ACTIVE = `
  SELECT id AS "membershipId", user_id AS "userId", roles,
         store_ids AS "storeIds"
  FROM memberships WHERE business_id = $1 AND active`;

export class MembershipRepository {
  /** Va con `TenantDb.run`. */
  async findActiveByUser(
    tx: Tx,
    businessId: string,
    userId: string,
  ): Promise<Membership | null> {
    const { rows } = await tx.query<Membership & object>(
      `${SELECT_ACTIVE} AND user_id = $2`,
      [businessId, userId],
    );
    return rows[0] ?? null;
  }

  /** Va con `TenantDb.run`. */
  async findActiveById(
    tx: Tx,
    businessId: string,
    membershipId: string,
  ): Promise<Membership | null> {
    const { rows } = await tx.query<Membership & object>(
      `${SELECT_ACTIVE} AND id = $2`,
      [businessId, membershipId],
    );
    return rows[0] ?? null;
  }

  /** Todo el equipo, activo o no, por nombre. Va con `TenantDb.run`. */
  async listRecords(tx: Tx, businessId: string): Promise<MemberRecord[]> {
    const { rows } = await tx.query<MemberRecord & object>(
      `${SELECT_RECORDS} ORDER BY u.name, m.id`,
      [businessId],
    );
    return rows;
  }

  /** Activa o no. Va con `TenantDb.run`. */
  async findRecord(
    tx: Tx,
    businessId: string,
    membershipId: string,
  ): Promise<MemberRecord | null> {
    const { rows } = await tx.query<MemberRecord & object>(
      `${SELECT_RECORDS} AND m.id = $2`,
      [businessId, membershipId],
    );
    return rows[0] ?? null;
  }

  /** Dueños que todavía pueden entrar: membresía y cuenta activas. */
  async countActiveOwners(tx: Tx, businessId: string): Promise<number> {
    const { rows } = await tx.query<{ count: number }>(
      `SELECT count(*)::int AS count
       FROM memberships m JOIN users u ON u.id = m.user_id
       WHERE m.business_id = $1 AND m.active AND u.active
         AND 'owner' = ANY (m.roles)`,
      [businessId],
    );
    return rows[0]!.count;
  }

  /** @returns `false` si la revisión ya no es `revision`. */
  async update(
    tx: Tx,
    businessId: string,
    membershipId: string,
    data: MembershipGrant & {
      readonly active: boolean;
      readonly revision: number;
    },
  ): Promise<boolean> {
    const { rowCount } = await tx.query(
      `UPDATE memberships
       SET roles = $4, store_ids = $5, active = $6,
           deactivated_at = CASE WHEN $6::boolean THEN NULL
             ELSE COALESCE(deactivated_at, now()) END,
           revision = revision + 1, updated_at = now()
       WHERE business_id = $1 AND id = $2 AND revision = $3`,
      [
        businessId,
        membershipId,
        data.revision,
        data.roles,
        data.storeIds,
        data.active,
      ],
    );
    return rowCount === 1;
  }

  /**
   * Las membresías activas de una persona con su negocio. Solo funciona con
   * `TenantDb.runAsUser`: las políticas `own_memberships` y `member_read` no
   * muestran nada con un negocio fijado.
   */
  async listOwn(tx: Tx, userId: string): Promise<MembershipSummary[]> {
    const { rows } = await tx.query<MembershipSummary & object>(
      `SELECT m.id AS "membershipId", b.id AS "businessId",
              b.name AS "businessName", b.status AS "businessStatus",
              m.roles, m.store_ids AS "storeIds"
       FROM memberships m JOIN businesses b ON b.id = m.business_id
       WHERE m.user_id = $1 AND m.active
       ORDER BY b.name, b.id`,
      [userId],
    );
    return rows;
  }

  /** Si con ese correo hay una membresía activa. Va con `TenantDb.run`. */
  async hasActiveEmail(
    tx: Tx,
    businessId: string,
    email: string,
  ): Promise<boolean> {
    const { rowCount } = await tx.query(
      `SELECT 1 FROM memberships m JOIN users u ON u.id = m.user_id
       WHERE m.business_id = $1 AND m.active AND u.email = $2`,
      [businessId, email],
    );
    return rowCount > 0;
  }

  /** La membresía de una persona, activa o no. */
  async findAnyByUser(
    tx: Tx,
    businessId: string,
    userId: string,
  ): Promise<{ membershipId: string; active: boolean } | null> {
    const { rows } = await tx.query<{ membershipId: string; active: boolean }>(
      `SELECT id AS "membershipId", active FROM memberships
       WHERE business_id = $1 AND user_id = $2`,
      [businessId, userId],
    );
    return rows[0] ?? null;
  }

  async insert(
    tx: Tx,
    businessId: string,
    userId: string,
    { roles, storeIds }: MembershipGrant,
  ): Promise<string> {
    const { rows } = await tx.query<{ id: string }>(
      `INSERT INTO memberships (business_id, user_id, roles, store_ids)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [businessId, userId, roles, storeIds],
    );
    return rows[0]!.id;
  }

  async reactivate(
    tx: Tx,
    businessId: string,
    membershipId: string,
    { roles, storeIds }: MembershipGrant,
  ): Promise<void> {
    await tx.query(
      `UPDATE memberships
       SET roles = $3, store_ids = $4, active = true, deactivated_at = NULL,
           revision = revision + 1, updated_at = now()
       WHERE business_id = $1 AND id = $2`,
      [businessId, membershipId, roles, storeIds],
    );
  }

  /**
   * Los dueños activos de varios negocios, del más antiguo al más nuevo. Para la
   * plataforma, que solo ve las membresías de dueño.
   */
  async listActiveOwners(
    tx: Tx,
    businessIds: readonly string[],
  ): Promise<ActiveOwner[]> {
    const { rows } = await tx.query<ActiveOwner & object>(
      `SELECT m.business_id AS "businessId", u.email, u.name
       FROM memberships m JOIN users u ON u.id = m.user_id
       WHERE m.business_id = ANY ($1::uuid[]) AND m.active
         AND 'owner' = ANY (m.roles)
       ORDER BY m.created_at, m.id`,
      [businessIds],
    );
    return rows;
  }
}
