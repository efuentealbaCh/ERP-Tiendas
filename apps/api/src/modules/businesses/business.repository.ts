/**
 * La fila del negocio (`businesses`): va con `TenantDb.run`. La plataforma es
 * quien la crea y cambia su estado.
 */
import type { BusinessStatus } from '@app/types';
import { and, eq, sql } from 'drizzle-orm';
import { businesses } from '../../infra/database/schema';
import type { Tx } from '../../infra/database/tenant-db';

export interface Business {
  readonly id: string;
  readonly name: string;
  readonly rut: string | null;
  readonly status: BusinessStatus;
  readonly revision: number;
}

const COLUMNS = {
  id: businesses.id,
  name: businesses.name,
  rut: businesses.rut,
  status: businesses.status,
  revision: businesses.revision,
};

export class BusinessRepository {
  async find(tx: Tx, businessId: string): Promise<Business | null> {
    const rows = await tx.db
      .select(COLUMNS)
      .from(businesses)
      .where(eq(businesses.id, businessId));
    return rows[0] ?? null;
  }

  /**
   * Bloquea la fila hasta el final de la transacción. No bloquea las claves
   * foráneas que apuntan al negocio.
   */
  async lock(tx: Tx, businessId: string): Promise<void> {
    await tx.db
      .select({ id: businesses.id })
      .from(businesses)
      .where(eq(businesses.id, businessId))
      .for('no key update');
  }

  /** @returns `null` si la revisión ya no es `revision`. */
  async update(
    tx: Tx,
    businessId: string,
    data: {
      readonly name: string;
      readonly rut: string | null;
      readonly revision: number;
    },
  ): Promise<Business | null> {
    const rows = await tx.db
      .update(businesses)
      .set({
        name: data.name,
        rut: data.rut,
        revision: sql`${businesses.revision} + 1`,
        updatedAt: sql`now()`,
      })
      .where(
        and(
          eq(businesses.id, businessId),
          eq(businesses.revision, data.revision),
        ),
      )
      .returning(COLUMNS);
    return rows[0] ?? null;
  }
}
