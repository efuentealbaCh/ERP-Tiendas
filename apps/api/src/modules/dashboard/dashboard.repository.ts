/**
 * Lecturas del inicio: va con `TenantDb.run` y cada consulta filtra además por
 * `business_id`. Lee tablas de varios módulos porque solo agrega; no escribe en
 * ninguna. `now` viene de quien llama: de él salen todos los días y períodos.
 */
import type { TopItem, TradeBucket, TradeDays } from '@app/types';
import type { Tx } from '../../infra/database/tenant-db';

const TOP_ITEMS = 5;

export interface StoreMoment {
  readonly businessId: string;
  readonly storeId: string;
  readonly now: Date;
}

/**
 * `$1` negocio, `$2` local, `$3` ahora, `$4` días. El período termina ahora y
 * empieza a la medianoche del local; el anterior mide lo mismo y termina a esta
 * misma hora, para no comparar un día a medias con uno completo.
 * `week_before` es el mismo período corrido 7 días, para comparar cada tramo.
 */
const PERIOD = `
  zone AS (
    SELECT timezone, ($3::timestamptz AT TIME ZONE timezone) AS local_now
    FROM stores WHERE business_id = $1 AND id = $2
  ),
  period AS (
    SELECT timezone, local_now::date AS today,
      ((local_now::date - ($4::int - 1))::timestamp AT TIME ZONE timezone) AS starts,
      ((local_now::date - ($4::int * 2 - 1))::timestamp AT TIME ZONE timezone) AS previous_starts,
      ((local_now - make_interval(days => $4::int)) AT TIME ZONE timezone) AS previous_ends,
      ((local_now::date - ($4::int + 6))::timestamp AT TIME ZONE timezone) AS week_before_starts,
      ((local_now - make_interval(days => 7)) AT TIME ZONE timezone) AS week_before_ends
    FROM zone
  )`;

/** Totales del período y del anterior de una tabla de documentos. */
const totalsOf = (table: string, at: string, counts: string) => `
  WITH ${PERIOD}
  SELECT
    coalesce(sum(d.total) FILTER (WHERE d.${at} >= p.starts), 0) AS total,
    count(*) FILTER (WHERE d.${at} >= p.starts) AS count,
    coalesce(sum(d.total) FILTER (WHERE d.${at} <= p.previous_ends), 0) AS previous
  FROM period p
  LEFT JOIN ${table} d ON d.business_id = $1 AND d.store_id = $2 AND ${counts}
    AND d.${at} >= p.previous_starts AND d.${at} <= $3`;

const COMPLETED = "d.status = 'completed'";
const SALES_TOTALS = totalsOf('sales', 'sold_at', COMPLETED);
// Un borrador tiene `confirmed_at` nulo: las comparaciones ya lo excluyen.
const PURCHASE_TOTALS = totalsOf('stock_receipts', 'confirmed_at', 'true');

// Con 7 días, `previous_ends` es esta hora de hace una semana.
const SALES_TODAY = `
  WITH ${PERIOD}, days AS (
    SELECT (today::timestamp AT TIME ZONE timezone) AS today_starts,
      ((today - 7)::timestamp AT TIME ZONE timezone) AS week_ago_starts,
      previous_ends AS week_ago_ends
    FROM period
  )
  SELECT
    coalesce(sum(d.total) FILTER (WHERE d.sold_at >= p.today_starts), 0) AS total,
    count(*) FILTER (WHERE d.sold_at >= p.today_starts) AS count,
    coalesce(sum(d.total) FILTER (WHERE d.sold_at <= p.week_ago_ends), 0) AS previous
  FROM days p
  LEFT JOIN sales d ON d.business_id = $1 AND d.store_id = $2 AND ${COMPLETED}
    AND d.sold_at >= p.week_ago_starts AND d.sold_at <= $3`;

export class DashboardRepository {
  /** Los totales del período de `days` días que termina ahora. */
  async salesTotals(tx: Tx, at: StoreMoment, days: number) {
    return this.totals(tx, SALES_TOTALS, at, days);
  }

  /** Hoy y el mismo día de la semana pasada, hasta esta misma hora. */
  async salesToday(tx: Tx, at: StoreMoment) {
    return this.totals(tx, SALES_TODAY, at, 7);
  }

  async purchaseTotals(tx: Tx, at: StoreMoment, days: number) {
    return this.totals(tx, PURCHASE_TOTALS, at, days);
  }

  /** Tramos de `size` días, sin saltos: los que no tuvieron nada van en cero. */
  async buckets(
    tx: Tx,
    { businessId, storeId, now }: StoreMoment,
    days: TradeDays,
    size: number,
  ): Promise<TradeBucket[]> {
    const { rows } = await tx.query<
      Pick<TradeBucket, 'from' | 'to'> &
        Record<Exclude<keyof TradeBucket, 'from' | 'to'>, string>
    >(
      `WITH ${PERIOD},
       amounts AS (
         SELECT (p.today - (d.sold_at AT TIME ZONE p.timezone)::date) / $5::int AS age,
                'sale' AS kind, d.total
         FROM period p
         JOIN sales d ON d.business_id = $1 AND d.store_id = $2 AND ${COMPLETED}
           AND d.sold_at >= p.starts AND d.sold_at <= $3
         UNION ALL
         SELECT (p.today - 7 - (d.sold_at AT TIME ZONE p.timezone)::date) / $5::int,
                'previous_sale', d.total
         FROM period p
         JOIN sales d ON d.business_id = $1 AND d.store_id = $2 AND ${COMPLETED}
           AND d.sold_at >= p.week_before_starts AND d.sold_at <= p.week_before_ends
         UNION ALL
         SELECT (p.today - (d.confirmed_at AT TIME ZONE p.timezone)::date) / $5::int,
                'purchase', d.total
         FROM period p
         JOIN stock_receipts d ON d.business_id = $1 AND d.store_id = $2
           AND d.confirmed_at >= p.starts AND d.confirmed_at <= $3
       )
       SELECT (p.today - (age * $5::int + $5::int - 1))::text AS "from",
              (p.today - age * $5::int)::text AS "to",
              coalesce(sum(a.total) FILTER (WHERE a.kind = 'sale'), 0) AS "sales",
              count(*) FILTER (WHERE a.kind = 'sale') AS "salesCount",
              coalesce(sum(a.total) FILTER (WHERE a.kind = 'previous_sale'), 0) AS "previousSales",
              coalesce(sum(a.total) FILTER (WHERE a.kind = 'purchase'), 0) AS "purchases",
              count(*) FILTER (WHERE a.kind = 'purchase') AS "purchasesCount"
       FROM period p
       CROSS JOIN generate_series(0, $4::int / $5::int - 1) AS age
       LEFT JOIN amounts a USING (age)
       GROUP BY p.today, age
       ORDER BY age DESC`,
      [businessId, storeId, now, days, size],
    );
    return rows.map((row) => ({
      from: row.from,
      to: row.to,
      sales: Number(row.sales),
      salesCount: Number(row.salesCount),
      previousSales: Number(row.previousSales),
      purchases: Number(row.purchases),
      purchasesCount: Number(row.purchasesCount),
    }));
  }

  /** Con el nombre de su venta más reciente. */
  async topItems(
    tx: Tx,
    { businessId, storeId, now }: StoreMoment,
    days: TradeDays,
  ): Promise<TopItem[]> {
    const { rows } = await tx.query<
      Omit<TopItem, 'quantity' | 'total'> & { quantity: string; total: string }
    >(
      `WITH ${PERIOD}
       SELECT l.item_id AS "itemId",
              (array_agg(l.name ORDER BY d.sold_at DESC))[1] AS name,
              (array_agg(l.unit ORDER BY d.sold_at DESC))[1] AS unit,
              sum(l.quantity) AS quantity,
              sum(l.total) AS total
       FROM period p
       JOIN sales d ON d.business_id = $1 AND d.store_id = $2 AND ${COMPLETED}
         AND d.sold_at >= p.starts AND d.sold_at <= $3
       JOIN sale_lines l ON l.business_id = $1 AND l.sale_id = d.id
       GROUP BY l.item_id
       ORDER BY sum(l.total) DESC, l.item_id
       LIMIT ${TOP_ITEMS}`,
      [businessId, storeId, now, days],
    );
    return rows.map((row) => ({
      ...row,
      quantity: Number(row.quantity),
      total: Number(row.total),
    }));
  }

  async lowStock(tx: Tx, businessId: string, storeId: string): Promise<number> {
    const { rows } = await tx.query<{ count: string }>(
      `SELECT count(*) AS count
       FROM stock_levels s
       JOIN catalog_items i ON i.business_id = $1 AND i.id = s.item_id
       WHERE s.business_id = $1 AND s.store_id = $2
         AND i.active AND s.quantity <= i.min_stock`,
      [businessId, storeId],
    );
    return Number(rows[0]!.count);
  }

  /** Todas las del día, también las que ya pasaron. */
  async appointmentsToday(
    tx: Tx,
    { businessId, storeId, now }: StoreMoment,
  ): Promise<number> {
    const { rows } = await tx.query<{ count: string }>(
      `WITH ${PERIOD}
       SELECT count(a.id) AS count
       FROM period p
       LEFT JOIN appointments a ON a.business_id = $1 AND a.store_id = $2
         AND a.status NOT IN ('cancelled', 'no_show')
         AND a.starts_at >= p.starts
         AND a.starts_at < ((p.today + 1)::timestamp AT TIME ZONE p.timezone)`,
      [businessId, storeId, now, 1],
    );
    return Number(rows[0]!.count);
  }

  async creditOwed(tx: Tx, businessId: string): Promise<number> {
    const { rows } = await tx.query<{ owed: string }>(
      `SELECT coalesce(sum(CASE kind WHEN 'charge' THEN amount ELSE -amount END), 0) AS owed
       FROM customer_account_movements WHERE business_id = $1`,
      [businessId],
    );
    return Number(rows[0]!.owed);
  }

  /** `sum` y `count` llegan como texto: son `bigint`. */
  private async totals(
    tx: Tx,
    sql: string,
    { businessId, storeId, now }: StoreMoment,
    days: number,
  ) {
    const { rows } = await tx.query<{
      total: string;
      previous: string;
      count: string;
    }>(sql, [businessId, storeId, now, days]);
    const { total, previous, count } = rows[0]!;
    return {
      total: Number(total),
      previousTotal: Number(previous),
      count: Number(count),
    };
  }
}
