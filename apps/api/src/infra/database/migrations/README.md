# Migraciones

Archivos SQL que `pnpm db:migrate` aplica como `erp_owner`. Todavía no hay ninguno: la primera llega en la fase 1.

- Nombre: `NNNN_descripcion_en_snake_case.sql` (`0001_create_users.sql`). El número no se repite.
- **Solo se agregan.** Una migración aplicada no se edita, no se renombra ni se borra: se corrige con otra de número mayor. El paso falla si cambia el contenido de una aplicada, si falta una intermedia o si aparece una nueva con número menor que la última aplicada. Si la base tiene migraciones posteriores a la última de esta versión (se volvió a desplegar una anterior), solo avisa.
- Cada archivo corre en su propia transacción. No uses `BEGIN`, `COMMIT` ni `ROLLBACK` (el paso lo detecta, pero cuando lo anterior al `COMMIT` ya quedó guardado), ni sentencias que no admiten transacción, como `CREATE INDEX CONCURRENTLY`.
- Los nombres sin esquema se crean en `public`. Allí `erp_app` recibe por defecto lectura y escritura sobre toda tabla nueva: si una tabla necesita menos, la migración debe revocarlo. `erp_platform` no recibe nada sin un `GRANT` explícito.
- Toda tabla de un negocio lleva su política de RLS en la misma migración (ver `CLAUDE.md`).
- Si una migración espera más de 30 s por un bloqueo de tabla, falla en vez de detener la aplicación.

El registro de lo aplicado está en `erp_migrations.applied_migrations`, un esquema al que `erp_app` y `erp_platform` no tienen acceso.
