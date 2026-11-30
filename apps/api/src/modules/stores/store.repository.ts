/**
 * Locales (`stores`): va con `TenantDb.run`. Cada consulta filtra además por
 * `business_id`. Los locales nunca se borran.
 */
import type { StoreDto } from '@app/types';
import type { Tx } from '../../infra/database/tenant-db';

export interface StoreData {
  readonly name: string;
  /** `nameKey(name)`. */
  readonly nameKey: string;
  readonly address: string | null;
  readonly timezone: string;
}

const COLUMNS = 'id, name, address, timezone, active, revision';

export class StoreRepository {
  /** Los locales del negocio, ordenados por nombre. */
  async list(tx: Tx, businessId: string): Promise<StoreDto[]> {
    const { rows } = await tx.query<StoreDto & object>(
      `SELECT ${COLUMNS} FROM stores
       WHERE business_id = $1 ORDER BY name_key, id`,
      [businessId],
    );
    return rows;
  }

  async find(
    tx: Tx,
    businessId: string,
    storeId: string,
  ): Promise<StoreDto | null> {
    const { rows } = await tx.query<StoreDto & object>(
      `SELECT ${COLUMNS} FROM stores WHERE business_id = $1 AND id = $2`,
      [businessId, storeId],
    );
    return rows[0] ?? null;
  }

  async countActive(tx: Tx, businessId: string): Promise<number> {
    const { rows } = await tx.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM stores
       WHERE business_id = $1 AND active`,
      [businessId],
    );
    return rows[0]!.count;
  }

  async insert(
    tx: Tx,
    businessId: string,
    { name, nameKey, address, timezone }: StoreData,
  ): Promise<StoreDto> {
    const { rows } = await tx.query<StoreDto & object>(
      `INSERT INTO stores (business_id, name, name_key, address, timezone)
       VALUES ($1, $2, $3, $4, $5) RETURNING ${COLUMNS}`,
      [businessId, name, nameKey, address, timezone],
    );
    return rows[0]!;
  }

  /** @returns `null` si la revisión ya no es `revision`. */
  async update(
    tx: Tx,
    businessId: string,
    storeId: string,
    data: StoreData & { readonly active: boolean; readonly revision: number },
  ): Promise<StoreDto | null> {
    const { rows } = await tx.query<StoreDto & object>(
      `UPDATE stores
       SET name = $4, name_key = $5, address = $6, timezone = $7, active = $8,
           revision = revision + 1, updated_at = now()
       WHERE business_id = $1 AND id = $2 AND revision = $3
       RETURNING ${COLUMNS}`,
      [
        businessId,
        storeId,
        data.revision,
        data.name,
        data.nameKey,
        data.address,
        data.timezone,
        data.active,
      ],
    );
    return rows[0] ?? null;
  }
}
