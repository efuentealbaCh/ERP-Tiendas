/**
 * Categorías del catálogo (`categories`): va con `TenantDb.run` y cada consulta
 * filtra además por `business_id`. Nunca se borran, solo se desactivan (D13).
 */
import type { CategoryDto } from '@app/types';
import { and, asc, eq, sql } from 'drizzle-orm';
import { categories } from '../../infra/database/schema';
import type { Tx } from '../../infra/database/tenant-db';

export interface CategoryData {
  readonly name: string;
  /** `nameKey(name)`. */
  readonly nameKey: string;
}

// Nombres calificados a mano: Drizzle omite la tabla de las columnas dentro de
// un `sql` en la lista del select, y `id` sería el del ítem.
const itemCount = sql<number>`(
  SELECT count(*)::int FROM catalog_items AS i
  WHERE i.business_id = categories.business_id AND i.category_id = categories.id
)`;

const COLUMNS = {
  id: categories.id,
  name: categories.name,
  active: categories.active,
  revision: categories.revision,
  itemCount,
};

export class CategoryRepository {
  /** Activas e inactivas, en el orden de D10 (la ñ entre la n y la o). */
  async list(tx: Tx, businessId: string): Promise<CategoryDto[]> {
    return tx.db
      .select(COLUMNS)
      .from(categories)
      .where(eq(categories.businessId, businessId))
      .orderBy(asc(categories.sortKey), asc(categories.id));
  }

  async find(
    tx: Tx,
    businessId: string,
    categoryId: string,
  ): Promise<CategoryDto | null> {
    const rows = await tx.db
      .select(COLUMNS)
      .from(categories)
      .where(
        and(
          eq(categories.businessId, businessId),
          eq(categories.id, categoryId),
        ),
      );
    return rows[0] ?? null;
  }

  async insert(
    tx: Tx,
    businessId: string,
    { name, nameKey }: CategoryData,
  ): Promise<CategoryDto> {
    const rows = await tx.db
      .insert(categories)
      .values({ businessId, name, nameKey })
      .returning({
        id: categories.id,
        name: categories.name,
        active: categories.active,
        revision: categories.revision,
      });
    return { ...rows[0]!, itemCount: 0 };
  }

  /** @returns `null` si la revisión ya no es `revision`. */
  async update(
    tx: Tx,
    businessId: string,
    categoryId: string,
    data: CategoryData & {
      readonly active: boolean;
      readonly revision: number;
    },
  ): Promise<CategoryDto | null> {
    const rows = await tx.db
      .update(categories)
      .set({
        name: data.name,
        nameKey: data.nameKey,
        active: data.active,
        revision: sql`${categories.revision} + 1`,
        updatedAt: sql`now()`,
      })
      .where(
        and(
          eq(categories.businessId, businessId),
          eq(categories.id, categoryId),
          eq(categories.revision, data.revision),
        ),
      )
      .returning({ id: categories.id });
    return rows[0] ? this.find(tx, businessId, categoryId) : null;
  }
}
