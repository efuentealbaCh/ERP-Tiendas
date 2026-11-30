/**
 * La fila del negocio (`businesses`): va con `TenantDb.run`. La plataforma es
 * quien la crea y cambia su estado.
 */
import type { BusinessStatus } from '@app/types';
import type { Tx } from '../../infra/database/tenant-db';

export interface Business {
  readonly id: string;
  readonly name: string;
  readonly rut: string | null;
  readonly status: BusinessStatus;
  readonly revision: number;
}

const COLUMNS = 'id, name, rut, status, revision';

export class BusinessRepository {
  async find(tx: Tx, businessId: string): Promise<Business | null> {
    const { rows } = await tx.query<Business & object>(
      `SELECT ${COLUMNS} FROM businesses WHERE id = $1`,
      [businessId],
    );
    return rows[0] ?? null;
  }

  /**
   * Bloquea la fila hasta el final de la transacción. No bloquea las claves
   * foráneas que apuntan al negocio.
   */
  async lock(tx: Tx, businessId: string): Promise<void> {
    await tx.query('SELECT 1 FROM businesses WHERE id = $1 FOR NO KEY UPDATE', [
      businessId,
    ]);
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
    const { rows } = await tx.query<Business & object>(
      `UPDATE businesses
       SET name = $3, rut = $4, revision = revision + 1, updated_at = now()
       WHERE id = $1 AND revision = $2
       RETURNING ${COLUMNS}`,
      [businessId, data.revision, data.name, data.rut],
    );
    return rows[0] ?? null;
  }
}
