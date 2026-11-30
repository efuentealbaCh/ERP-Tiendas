/**
 * La ficha de los negocios como la ve el operador: va con `PlatformDb`. La
 * plataforma los crea y cambia su estado; no lee nada más de ellos.
 */
import type { BusinessStatus } from '@app/types';
import type { Tx } from '../../infra/database/tenant-db';
import type { AuditPosition } from '../audit/audit-cursor';

export interface PlatformBusiness {
  readonly id: string;
  readonly name: string;
  readonly rut: string | null;
  readonly status: BusinessStatus;
  readonly createdAt: Date;
  /** `createdAt` con microsegundos, para el cursor. */
  readonly cursorAt: string;
}

export interface PlatformBusinessSearch {
  readonly status?: BusinessStatus;
  readonly q?: string;
  /** Solo los anteriores a este. */
  readonly after: AuditPosition | null;
  readonly limit: number;
}

const COLUMNS = `
  id, name, rut, status, created_at AS "createdAt",
  to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
    AS "cursorAt"`;

/**
 * Para buscar sin mayúsculas ni tildes. La ñ se conserva: es otra letra. No
 * reemplaza a `nameKey()`, que es la regla de los nombres únicos.
 */
const folded = (expression: string) =>
  `translate(lower(${expression}), 'áàäâãéèëêíìïîóòöôõúùüû',
             'aaaaaeeeeiiiiooooouuuu')`;

export class PlatformBusinessRepository {
  /** Del más nuevo al más antiguo. Los valores van siempre como parámetros. */
  async list(
    tx: Tx,
    search: PlatformBusinessSearch,
  ): Promise<PlatformBusiness[]> {
    const params: unknown[] = [];
    const param = (value: unknown) => `$${params.push(value)}`;
    const where = ['true'];
    if (search.status) where.push(`status = ${param(search.status)}`);
    if (search.q) {
      // Sin `LIKE`: `%` y `_` son texto.
      where.push(
        `position(${folded(`${param(search.q)}::text`)}
                  IN ${folded('name')}) > 0`,
      );
    }
    if (search.after) {
      where.push(
        `(created_at, id) < (${param(search.after.at)}::timestamptz,
                             ${param(search.after.id)}::uuid)`,
      );
    }
    const { rows } = await tx.query<PlatformBusiness & object>(
      `SELECT ${COLUMNS} FROM businesses WHERE ${where.join(' AND ')}
       ORDER BY businesses.created_at DESC, id DESC
       LIMIT ${param(search.limit)}`,
      params,
    );
    return rows;
  }

  async find(tx: Tx, businessId: string): Promise<PlatformBusiness | null> {
    const { rows } = await tx.query<PlatformBusiness & object>(
      `SELECT ${COLUMNS} FROM businesses WHERE id = $1`,
      [businessId],
    );
    return rows[0] ?? null;
  }

  async insert(
    tx: Tx,
    data: {
      readonly name: string;
      readonly rut: string | null;
      readonly createdByUserId: string;
    },
  ): Promise<PlatformBusiness> {
    const { rows } = await tx.query<PlatformBusiness & object>(
      `INSERT INTO businesses (name, rut, created_by_user_id)
       VALUES ($1, $2, $3) RETURNING ${COLUMNS}`,
      [data.name, data.rut, data.createdByUserId],
    );
    return rows[0]!;
  }

  /**
   * Cambio condicional: de dos simultáneos gana uno.
   *
   * @returns `false` si no existe o no estaba en `from`.
   */
  async changeStatus(
    tx: Tx,
    businessId: string,
    from: BusinessStatus,
    to: BusinessStatus,
  ): Promise<boolean> {
    const { rowCount } = await tx.query(
      `UPDATE businesses
       SET status = $3, status_changed_at = now(), revision = revision + 1,
           updated_at = now()
       WHERE id = $1 AND status = $2`,
      [businessId, from, to],
    );
    return rowCount === 1;
  }
}
