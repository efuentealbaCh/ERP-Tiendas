/**
 * Lectura de clientes y su cuenta: va con `TenantDb.run` y cada consulta filtra
 * además por `business_id`. El saldo se calcula siempre desde los movimientos.
 */
import {
  CUSTOMER_MOVEMENTS,
  type AccountMovementDto,
  type CustomerFilter,
  type CustomerRowDto,
  type CustomersSummaryDto,
} from '@app/types';
import type { Tx } from '../../infra/database/tenant-db';
import type { CatalogPosition } from '../catalog/catalog-cursor';

export interface CustomerSearch {
  readonly nameKey: string | null;
  /** Dígitos buscados en el teléfono. */
  readonly phone: string | null;
  readonly filter: CustomerFilter | null;
  readonly after: CatalogPosition | null;
  readonly limit: number;
}

export type CustomerRow = CustomerRowDto & { readonly sortKey: string };

const SELECT = `
  SELECT c.id, c.name, c.phone, c.credit_limit AS "creditLimit",
         b.balance::int AS balance, c.sort_key AS "sortKey"`;
const FROM = `
  FROM customers c
  CROSS JOIN LATERAL (
    SELECT coalesce(sum(CASE m.kind WHEN 'charge' THEN m.amount ELSE -m.amount END), 0) AS balance
    FROM customer_account_movements m
    WHERE m.business_id = $1 AND m.customer_id = c.id
  ) b
  WHERE c.business_id = $1`;

export class CustomersRepository {
  async list(
    tx: Tx,
    businessId: string,
    { nameKey, phone, filter, after, limit }: CustomerSearch,
  ): Promise<CustomerRow[]> {
    const { rows } = await tx.query<CustomerRow>(
      `${SELECT} ${FROM}
         AND (($2::text IS NULL AND $3::text IS NULL)
              OR strpos(c.name_key, $2) > 0 OR strpos(c.phone, $3) > 0)
         AND ($4::text IS NULL
              OR CASE $4 WHEN 'credit' THEN c.credit_limit IS NOT NULL
                         ELSE b.balance > 0 END)
         AND ($5::text IS NULL OR (c.sort_key, c.id) > ($5 COLLATE "C", $6::uuid))
       ORDER BY c.sort_key, c.id
       LIMIT $7`,
      [
        businessId,
        nameKey,
        phone,
        filter,
        after?.sortKey ?? null,
        after?.id ?? null,
        limit,
      ],
    );
    return rows;
  }

  async find(
    tx: Tx,
    businessId: string,
    customerId: string,
  ): Promise<CustomerRow | null> {
    const { rows } = await tx.query<CustomerRow>(
      `${SELECT} ${FROM} AND c.id = $2`,
      [businessId, customerId],
    );
    return rows[0] ?? null;
  }

  async summary(tx: Tx, businessId: string): Promise<CustomersSummaryDto> {
    const { rows } = await tx.query<Record<keyof CustomersSummaryDto, string>>(
      `SELECT count(*) AS customers, count(*) FILTER (WHERE b.balance > 0) AS debtors,
              coalesce(sum(b.balance), 0) AS owed ${FROM}`,
      [businessId],
    );
    const { customers, debtors, owed } = rows[0]!;
    return {
      customers: Number(customers),
      debtors: Number(debtors),
      owed: Number(owed),
    };
  }

  async movements(
    tx: Tx,
    businessId: string,
    customerId: string,
  ): Promise<AccountMovementDto[]> {
    const { rows } = await tx.query<
      Omit<AccountMovementDto, 'at'> & { at: Date }
    >(
      `SELECT id, at, kind, amount FROM customer_account_movements
       WHERE business_id = $1 AND customer_id = $2
       ORDER BY at DESC, id DESC LIMIT ${CUSTOMER_MOVEMENTS}`,
      [businessId, customerId],
    );
    return rows.map((row) => ({ ...row, at: row.at.toISOString() }));
  }
}
