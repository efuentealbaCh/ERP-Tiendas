/**
 * Lectura de ventas: va con `TenantDb.run` y cada consulta filtra además por
 * `business_id`. Los días son los del local.
 */
import type { SaleDto, SaleLineDto } from '@app/types';
import type { InstantPosition } from '../../http/instant-cursor';
import type { Tx } from '../../infra/database/tenant-db';

/** `$1` negocio, `$2` local, `$3` día. */
const OF_THE_DAY = `
  FROM sales d
  JOIN stores st ON st.business_id = $1 AND st.id = $2
  WHERE d.business_id = $1 AND d.store_id = $2
    AND d.sold_at >= ($3::date::timestamp AT TIME ZONE st.timezone)
    AND d.sold_at < (($3::date + 1)::timestamp AT TIME ZONE st.timezone)`;

export class SalesRepository {
  /** El día de hoy en el local, `AAAA-MM-DD`. */
  async today(tx: Tx, businessId: string, storeId: string): Promise<string> {
    const { rows } = await tx.query<{ today: string }>(
      `SELECT (now() AT TIME ZONE timezone)::date::text AS today
       FROM stores WHERE business_id = $1 AND id = $2`,
      [businessId, storeId],
    );
    return rows[0]!.today;
  }

  async totals(tx: Tx, businessId: string, storeId: string, date: string) {
    const { rows } = await tx.query<
      Record<'count' | 'total' | 'voided', string>
    >(
      `SELECT count(*) FILTER (WHERE d.status = 'completed') AS count,
              coalesce(sum(d.total) FILTER (WHERE d.status = 'completed'), 0) AS total,
              count(*) FILTER (WHERE d.status = 'voided') AS voided
       ${OF_THE_DAY}`,
      [businessId, storeId, date],
    );
    const { count, total, voided } = rows[0]!;
    return {
      count: Number(count),
      total: Number(total),
      voided: Number(voided),
    };
  }

  /** De la más reciente a la más antigua, con sus líneas. */
  async list(
    tx: Tx,
    businessId: string,
    storeId: string,
    date: string,
    after: InstantPosition | null,
    limit: number,
  ): Promise<{ sale: SaleDto; position: InstantPosition }[]> {
    const { rows } = await tx.query<
      Omit<SaleDto, 'soldAt' | 'lines'> & {
        soldAt: Date;
        position: string;
        lines: SaleLineDto[];
      }
    >(
      `SELECT p.id, p.sold_at AS "soldAt", to_char(p.sold_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS position, p.status, p.total,
              c.name AS "customerName", l.lines
       FROM (
         SELECT d.* ${OF_THE_DAY}
           AND ($4::text IS NULL OR (d.sold_at, d.id) < ($4::timestamptz, $5::uuid))
         ORDER BY d.sold_at DESC, d.id DESC
         LIMIT $6
       ) p
       LEFT JOIN customers c ON c.business_id = $1 AND c.id = p.customer_id
       CROSS JOIN LATERAL (
         SELECT coalesce(json_agg(json_build_object(
           'id', sl.id, 'name', sl.name, 'unit', sl.unit, 'quantity', sl.quantity,
           'unitPrice', sl.unit_price, 'total', sl.total) ORDER BY sl.id), '[]') AS lines
         FROM sale_lines sl WHERE sl.business_id = $1 AND sl.sale_id = p.id
       ) l
       ORDER BY p.sold_at DESC, p.id DESC`,
      [businessId, storeId, date, after?.at ?? null, after?.id ?? null, limit],
    );
    return rows.map(({ position, soldAt, ...sale }) => ({
      sale: { ...sale, soldAt: soldAt.toISOString() },
      position: { at: position, id: sale.id },
    }));
  }
}
