import type { MembershipSummary, Role } from '@app/types';
import { and, asc, count, eq, inArray, sql, type SQL } from 'drizzle-orm';
import { businesses, memberships, users } from '../../infra/database/schema';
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

const ACTIVE_COLUMNS = {
  membershipId: memberships.id,
  userId: memberships.userId,
  roles: memberships.roles,
  storeIds: memberships.storeIds,
};

const RECORD_COLUMNS = {
  ...ACTIVE_COLUMNS,
  name: users.name,
  email: users.email,
  active: memberships.active,
  revision: memberships.revision,
};

const isOwner = sql`'owner' = ANY (${memberships.roles})`;

const byId = (businessId: string, membershipId: string) =>
  and(eq(memberships.businessId, businessId), eq(memberships.id, membershipId));

export class MembershipRepository {
  private async findActive(
    tx: Tx,
    businessId: string,
    match: SQL,
  ): Promise<Membership | null> {
    const rows = await tx.db
      .select(ACTIVE_COLUMNS)
      .from(memberships)
      .where(
        and(
          eq(memberships.businessId, businessId),
          eq(memberships.active, true),
          match,
        ),
      );
    return rows[0] ?? null;
  }

  private records(tx: Tx, match: SQL | undefined) {
    return tx.db
      .select(RECORD_COLUMNS)
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(match);
  }

  /** Va con `TenantDb.run`. */
  findActiveByUser(
    tx: Tx,
    businessId: string,
    userId: string,
  ): Promise<Membership | null> {
    return this.findActive(tx, businessId, eq(memberships.userId, userId));
  }

  /** Va con `TenantDb.run`. */
  findActiveById(
    tx: Tx,
    businessId: string,
    membershipId: string,
  ): Promise<Membership | null> {
    return this.findActive(tx, businessId, eq(memberships.id, membershipId));
  }

  /** Todo el equipo, activo o no, por nombre. Va con `TenantDb.run`. */
  async listRecords(tx: Tx, businessId: string): Promise<MemberRecord[]> {
    return this.records(tx, eq(memberships.businessId, businessId)).orderBy(
      asc(users.name),
      asc(memberships.id),
    );
  }

  /** Activa o no. Va con `TenantDb.run`. */
  async findRecord(
    tx: Tx,
    businessId: string,
    membershipId: string,
  ): Promise<MemberRecord | null> {
    const rows = await this.records(tx, byId(businessId, membershipId));
    return rows[0] ?? null;
  }

  /** Dueños que todavía pueden entrar: membresía y cuenta activas. */
  async countActiveOwners(tx: Tx, businessId: string): Promise<number> {
    const rows = await tx.db
      .select({ count: count() })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(
        and(
          eq(memberships.businessId, businessId),
          eq(memberships.active, true),
          eq(users.active, true),
          isOwner,
        ),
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
    const { rowCount } = await tx.db
      .update(memberships)
      .set({
        roles: [...data.roles],
        storeIds: [...data.storeIds],
        active: data.active,
        deactivatedAt: data.active
          ? null
          : sql`coalesce(${memberships.deactivatedAt}, now())`,
        revision: sql`${memberships.revision} + 1`,
        updatedAt: sql`now()`,
      })
      .where(
        and(
          byId(businessId, membershipId),
          eq(memberships.revision, data.revision),
        ),
      );
    return rowCount === 1;
  }

  /**
   * Las membresías activas de una persona con su negocio. Solo funciona con
   * `TenantDb.runAsUser`: las políticas `own_memberships` y `member_read` no
   * muestran nada con un negocio fijado.
   */
  async listOwn(tx: Tx, userId: string): Promise<MembershipSummary[]> {
    return tx.db
      .select({
        membershipId: memberships.id,
        businessId: businesses.id,
        businessName: businesses.name,
        businessStatus: businesses.status,
        roles: memberships.roles,
        storeIds: memberships.storeIds,
      })
      .from(memberships)
      .innerJoin(businesses, eq(businesses.id, memberships.businessId))
      .where(and(eq(memberships.userId, userId), eq(memberships.active, true)))
      .orderBy(asc(businesses.name), asc(businesses.id));
  }

  /** Si con ese correo hay una membresía activa. Va con `TenantDb.run`. */
  async hasActiveEmail(
    tx: Tx,
    businessId: string,
    email: string,
  ): Promise<boolean> {
    const rows = await tx.db
      .select({ id: memberships.id })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(
        and(
          eq(memberships.businessId, businessId),
          eq(memberships.active, true),
          eq(users.email, email),
        ),
      );
    return rows.length > 0;
  }

  /** La membresía de una persona, activa o no. */
  async findAnyByUser(
    tx: Tx,
    businessId: string,
    userId: string,
  ): Promise<{ membershipId: string; active: boolean } | null> {
    const rows = await tx.db
      .select({ membershipId: memberships.id, active: memberships.active })
      .from(memberships)
      .where(
        and(
          eq(memberships.businessId, businessId),
          eq(memberships.userId, userId),
        ),
      );
    return rows[0] ?? null;
  }

  async insert(
    tx: Tx,
    businessId: string,
    userId: string,
    { roles, storeIds }: MembershipGrant,
  ): Promise<string> {
    const rows = await tx.db
      .insert(memberships)
      .values({
        businessId,
        userId,
        roles: [...roles],
        storeIds: [...storeIds],
      })
      .returning({ id: memberships.id });
    return rows[0]!.id;
  }

  async reactivate(
    tx: Tx,
    businessId: string,
    membershipId: string,
    { roles, storeIds }: MembershipGrant,
  ): Promise<void> {
    await tx.db
      .update(memberships)
      .set({
        roles: [...roles],
        storeIds: [...storeIds],
        active: true,
        deactivatedAt: null,
        revision: sql`${memberships.revision} + 1`,
        updatedAt: sql`now()`,
      })
      .where(byId(businessId, membershipId));
  }

  /**
   * Los dueños activos de varios negocios, del más antiguo al más nuevo. Para la
   * plataforma, que solo ve las membresías de dueño.
   */
  async listActiveOwners(
    tx: Tx,
    businessIds: readonly string[],
  ): Promise<ActiveOwner[]> {
    return tx.db
      .select({
        businessId: memberships.businessId,
        email: users.email,
        name: users.name,
      })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(
        and(
          inArray(memberships.businessId, [...businessIds]),
          eq(memberships.active, true),
          isOwner,
        ),
      )
      .orderBy(asc(memberships.createdAt), asc(memberships.id));
  }
}
