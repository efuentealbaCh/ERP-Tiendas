# Migraciones

Archivos SQL que `pnpm db:migrate` aplica como `erp_owner`.

- Nombre: `NNNN_descripcion_en_snake_case.sql` (`0001_create_users.sql`). El número no se repite.
- **Solo se agregan.** Una migración aplicada no se edita, no se renombra ni se borra: se corrige con otra de número mayor. El paso falla si cambia el contenido de una aplicada, si falta una intermedia o si aparece una nueva con número menor que la última aplicada. Si la base tiene migraciones posteriores a la última de esta versión (se volvió a desplegar una anterior), solo avisa.
- Cada archivo corre en su propia transacción. No uses `BEGIN`, `COMMIT` ni `ROLLBACK` (el paso lo detecta, pero cuando lo anterior al `COMMIT` ya quedó guardado), ni sentencias que no admiten transacción, como `CREATE INDEX CONCURRENTLY`.
- Los nombres sin esquema se crean en `public`. **Lo nuevo nace cerrado**: ni `erp_app` ni `erp_platform` reciben permisos por defecto sobre tablas, secuencias o funciones (`0001_restrict_default_privileges.sql`). Cada migración concede lo justo, por columna cuando importa (`GRANT SELECT, INSERT (a, b), UPDATE (b) ON t TO erp_app`). Nunca `TRUNCATE`, `REFERENCES`, `TRIGGER` ni `MAINTAIN` a las apps, ni `EXECUTE` sin necesidad: `infra/scripts/sql/verify-database.sql` lo comprueba.
- Toda tabla de un negocio (con `business_id`, y `businesses`) lleva en la misma migración RLS activada, forzada y su política (ver `CLAUDE.md`). **Antes de cada `COMMIT` el paso lo comprueba** y deshace la migración si alguna queda sin eso.
- Para rellenar datos de una tabla con RLS forzada, dentro de la misma migración: `ALTER TABLE t NO FORCE ROW LEVEL SECURITY;`, el relleno y `ALTER TABLE t FORCE ROW LEVEL SECURITY;`. Si `FORCE` no vuelve, la comprobación anterior deshace todo.
- Si una migración espera más de 30 s por un bloqueo de tabla, falla en vez de detener la aplicación.

El registro de lo aplicado está en `erp_migrations.applied_migrations`, un esquema al que `erp_app` y `erp_platform` no tienen acceso.
