import type { ClientBase } from 'pg';

/**
 * Tablas de un negocio que no cumplen la regla de `CLAUDE.md`: toda tabla con
 * columna `business_id`, y `public.businesses` (aislada por su `id`), debe tener
 * la seguridad por filas activada, forzada y con al menos una política.
 *
 * Solo lee catálogos, así que la puede ejecutar cualquier rol: el migrador la
 * corre como `erp_owner` antes de cada `COMMIT` y las pruebas como `erp_app`.
 * `infra/scripts/sql/verify-database.sql` hace la misma comprobación para el
 * humo y la restauración; si cambia una, cambia la otra.
 */
const TABLES_WITHOUT_RLS = `
  SELECT format('%I.%I: row-level security is %s', n.nspname, c.relname,
    concat_ws(', ',
      CASE WHEN NOT c.relrowsecurity THEN 'not enabled' END,
      CASE WHEN NOT c.relforcerowsecurity THEN 'not forced' END,
      CASE WHEN NOT EXISTS (SELECT FROM pg_policy p WHERE p.polrelid = c.oid)
        THEN 'without a policy' END)) AS problem
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE c.relkind IN ('r', 'p')
    AND n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
    AND (EXISTS (SELECT FROM pg_attribute a
                 WHERE a.attrelid = c.oid AND a.attname = 'business_id'
                   AND NOT a.attisdropped)
         OR (n.nspname = 'public' AND c.relname = 'businesses'))
    AND (NOT c.relrowsecurity OR NOT c.relforcerowsecurity
         OR NOT EXISTS (SELECT FROM pg_policy p WHERE p.polrelid = c.oid))
  ORDER BY 1
`;

/**
 * Lista las tablas de un negocio sin RLS completa, una línea por tabla.
 *
 * @param client Conexión (o transacción) de cualquier rol.
 * @returns Vacío si todas cumplen.
 */
export async function findTablesWithoutRls(
  client: Pick<ClientBase, 'query'>,
): Promise<string[]> {
  const { rows } = await client.query<{ problem: string }>(TABLES_WITHOUT_RLS);
  return rows.map((row) => row.problem);
}
