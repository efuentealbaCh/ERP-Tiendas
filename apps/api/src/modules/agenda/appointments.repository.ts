/**
 * Lectura de citas: va con `TenantDb.run` y cada consulta filtra además por
 * `business_id`. Los días son los del local.
 */
import type { AppointmentDto, AppointmentsQuery } from '@app/types';
import type { Tx } from '../../infra/database/tenant-db';

export class AppointmentsRepository {
  /** Las que empiezan en esos días, en orden de hora. */
  async list(
    tx: Tx,
    businessId: string,
    storeId: string,
    { from, days }: AppointmentsQuery,
  ): Promise<AppointmentDto[]> {
    const { rows } = await tx.query<
      Omit<AppointmentDto, 'startsAt' | 'endsAt'> & {
        startsAt: Date;
        endsAt: Date;
      }
    >(
      `SELECT a.id, a.starts_at AS "startsAt", a.ends_at AS "endsAt", a.status,
              json_build_object('id', i.id, 'name', i.name,
                'price', coalesce(p.price, i.price)) AS service,
              json_build_object('id', c.id, 'name', c.name, 'phone', c.phone) AS customer
       FROM appointments a
       JOIN stores st ON st.business_id = $1 AND st.id = $2
       JOIN catalog_items i ON i.business_id = $1 AND i.id = a.item_id
       JOIN customers c ON c.business_id = $1 AND c.id = a.customer_id
       LEFT JOIN store_prices p
         ON p.business_id = $1 AND p.store_id = $2 AND p.item_id = i.id
       WHERE a.business_id = $1 AND a.store_id = $2
         AND a.starts_at >= ($3::date::timestamp AT TIME ZONE st.timezone)
         AND a.starts_at < (($3::date + $4::int)::timestamp AT TIME ZONE st.timezone)
       ORDER BY a.starts_at, a.id`,
      [businessId, storeId, from, days],
    );
    return rows.map((row) => ({
      ...row,
      startsAt: row.startsAt.toISOString(),
      endsAt: row.endsAt.toISOString(),
    }));
  }
}
