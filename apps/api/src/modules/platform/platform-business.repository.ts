/**
 * La ficha de los negocios como la ve el operador: va con `PlatformDb`. La
 * plataforma los crea y cambia su estado; no lee nada más de ellos.
 */
import type { BusinessStatus } from '@app/types';
import { and, desc, eq, sql, type SQLWrapper } from 'drizzle-orm';
import { pgTable, text, uuid } from 'drizzle-orm/pg-core';
import { businesses } from '../../infra/database/schema';
import type { Tx } from '../../infra/database/tenant-db';
import type { InstantPosition } from '../../http/instant-cursor';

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
  readonly after: InstantPosition | null;
  readonly limit: number;
}

const COLUMNS = {
  id: businesses.id,
  name: businesses.name,
  rut: businesses.rut,
  status: businesses.status,
  createdAt: businesses.createdAt,
  cursorAt: sql<string>`to_char(${businesses.createdAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
};

/*
 * El `GRANT INSERT` de `erp_platform` es por columna y Drizzle nombra todas las
 * de la tabla: se inserta con una definición que solo tiene las permitidas.
 */
const platformInsert = pgTable('businesses', {
  name: text('name').notNull(),
  rut: text('rut'),
  createdByUserId: uuid('created_by_user_id'),
});

/**
 * Para buscar sin mayúsculas ni tildes. La ñ se conserva: es otra letra. No
 * reemplaza a `nameKey()`, que es la regla de los nombres únicos.
 */
const folded = (expression: SQLWrapper) =>
  sql`translate(lower(${expression}), 'áàäâãéèëêíìïîóòöôõúùüû',
                'aaaaaeeeeiiiiooooouuuu')`;

export class PlatformBusinessRepository {
  /** Del más nuevo al más antiguo. */
  async list(
    tx: Tx,
    search: PlatformBusinessSearch,
  ): Promise<PlatformBusiness[]> {
    const { status, q, after } = search;
    return tx.db
      .select(COLUMNS)
      .from(businesses)
      .where(
        and(
          status ? eq(businesses.status, status) : undefined,
          // Sin `LIKE`: `%` y `_` son texto.
          q
            ? sql`position(${folded(sql`${q}::text`)} IN ${folded(businesses.name)}) > 0`
            : undefined,
          after
            ? sql`(${businesses.createdAt}, ${businesses.id}) < (${after.at}::timestamptz, ${after.id}::uuid)`
            : undefined,
        ),
      )
      .orderBy(desc(businesses.createdAt), desc(businesses.id))
      .limit(search.limit);
  }

  async find(tx: Tx, businessId: string): Promise<PlatformBusiness | null> {
    const rows = await tx.db
      .select(COLUMNS)
      .from(businesses)
      .where(eq(businesses.id, businessId));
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
    const rows = await tx.db
      .insert(platformInsert)
      .values({
        name: data.name,
        rut: data.rut,
        createdByUserId: data.createdByUserId,
      })
      .returning(COLUMNS);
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
    const { rowCount } = await tx.db
      .update(businesses)
      .set({
        status: to,
        statusChangedAt: sql`now()`,
        revision: sql`${businesses.revision} + 1`,
        updatedAt: sql`now()`,
      })
      .where(and(eq(businesses.id, businessId), eq(businesses.status, from)));
    return rowCount === 1;
  }
}
