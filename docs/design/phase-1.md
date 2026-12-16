# Diseño de la fase 1: acceso, negocios, locales y miembros

**Tarea:** T1.0. **Estado:** **aprobado** por el dueño del producto el 2026-11-30, con las opciones recomendadas en D1 a D8 (las marcas «Por aprobar» quedan resueltas así; D1 es la opción B y D3, 15 caracteres). **Fecha:** 2026-11-30.

Fuentes: `CLAUDE.md`, `docs/PRODUCT.md`, `docs/tasks/phase-0.md` y `phase-1.md`, `infra/postgres/init/01-roles.sh`, `infra/scripts/sql/verify-database.sql`, el migrador y `http/routes.ts` de la api, y las pantallas de la plantilla. Los contratos en TypeScript están en `packages/types/src/` (`common.ts`, `errors.ts`, `auth.ts`, `businesses.ts`, `members.ts`, `platform.ts`, `audit.ts`, `email-jobs.ts`).

Marcas usadas en todo el documento:

- **[Decidido]**: ya está en `CLAUDE.md`, `PRODUCT.md` o `phase-1.md`. Aquí solo se concreta.
- **[Propuesto]**: lo propone este diseño; se aprueba junto con el documento.
- **[Por aprobar Dn]**: depende de una de las decisiones de la sección 0.
- **[Verificado]**: comprobado en un PostgreSQL 18.7 desechable (sección 15).
- **[Sin verificar]**: afirmación que no se pudo comprobar; la tarea indicada debe hacerlo.

El segundo factor de autenticación queda fuera de la fase **[Decidido]** y no se diseña.

---

## 0. Decisiones que debes aprobar

Cada una dice qué se elige, la recomendación y qué pasa después. Las que cambian una línea de `CLAUDE.md` lo indican; si se aprueban, el cambio de `CLAUDE.md` va en el pull request de la tarea que las usa.

### D1. Cómo se reconoce un enlace de invitación

Cuando alguien abre el enlace de invitación todavía no se sabe de qué negocio es, y la seguridad por filas oculta las invitaciones de todos los negocios.

- **A (lo que dice hoy `CLAUDE.md`).** Una función especial de la base de datos busca la invitación saltándose la seguridad por filas. Para que funcione hace falta un rol de base de datos nuevo (`erp_lookup`) creado por el superusuario. En las bases ya creadas hay que recrear el volumen o ejecutar un SQL a mano.
- **B.** El enlace lleva el identificador del negocio además del secreto (`<idNegocio>.<secreto>`). La api busca la invitación **dentro** de ese negocio; si alguien cambia el identificador, simplemente no la encuentra. No hay función especial ni rol nuevo.

**Recomiendo B.** Es más simple y elimina la única función con privilegios elevados de la fase: la verificación de la base puede exigir que no exista ninguna. El identificador del negocio no es secreto (lo que autoriza es el secreto) y el enlace lo recibe justamente la persona invitada a ese negocio. **Consecuencia:** cambia la línea de `CLAUDE.md` «An invitation token is resolved by one narrow SECURITY DEFINER function…». Ambas opciones están diseñadas (sección 2.4) y verificadas.

### D2. Que las tablas nuevas nazcan cerradas

Hoy `01-roles.sh` da a la aplicación (`erp_app`) lectura y escritura automáticas en **toda** tabla nueva. En las tablas de un negocio eso no filtra datos (la seguridad por filas devuelve 0 filas), pero en las tablas globales (`users`, `sessions`) las deja abiertas por defecto.

- **Sí (recomendado):** ningún permiso automático; cada migración concede lo justo, columna por columna cuando importa (como ya se hace con `erp_platform`).
- **No:** se mantiene el permiso automático y cada migración quita lo que sobra.

**Consecuencia del sí:** olvidar un permiso produce un error visible en las pruebas en vez de un permiso de más. No exige recrear bases: la migración `0001` lo aplica en las existentes.

### D3. Largo mínimo de la contraseña

Sin segundo factor, la contraseña es la única protección de la cuenta. La guía NIST SP 800-63B-4 exige **15 caracteres** cuando la contraseña es el único factor y una lista de contraseñas comunes prohibidas ([fuente](https://pages.nist.gov/800-63-4/sp800-63b.html)).

- **15 caracteres (recomendado)**, sin reglas de mayúsculas ni símbolos, con lista de contraseñas comunes. La pantalla sugiere usar una frase.
- **12 caracteres**, con la misma lista.

**Consecuencia:** la clave se escribe pocas veces (la sesión dura semanas y los cajeros cambian con PIN), así que 15 molesta poco. `PASSWORD_MIN_LENGTH` en `@app/types` queda en 15 hasta que decidas.

### D4. Cuánto dura una sesión abierta

- **A (recomendado):** se cierra tras **7 días sin uso** y, en cualquier caso, a los **30 días**.
- **B:** 30 días sin uso y 90 días como máximo.

**Consecuencia de A:** la computadora de la caja pide la clave una vez al mes; una sesión robada sirve como mucho 30 días. Cerrar sesión, cambiar la clave o desactivar a la persona la cortan **al instante** (sección 6).

### D5. Qué permisos tiene la computadora de la caja cuando un cajero entra con su PIN

La sesión queda abierta con la cuenta de quien la inició (por ejemplo, la dueña) y los cajeros se turnan con su PIN.

- **A (recomendado):** desde que un cajero entra con su PIN, **toda** la sesión funciona con los permisos de ese cajero, solo en ese negocio y ese local, hasta que otra persona entre con su PIN. Para volver a los permisos de la dueña, ella también usa su PIN.
- **B:** el PIN solo cambia quién vende; el resto de las pantallas sigue con la cuenta que abrió la sesión.

**Consecuencia de A:** un cajero nunca hereda los permisos de quien abrió la sesión. Con B, cualquiera frente a la caja podría entrar a «Equipo» o «Ajustes» con los permisos de la dueña.

**Ajuste aprobado el 2026-12-03:** con un cajero activo, **aunque sea la dueña**, la gestión del negocio solo se consulta. Invitar (y reenviar o revocar invitaciones), cambiar miembros (incluido restablecer un PIN) y editar el negocio, sus locales y módulos exigen la cuenta (403 `ACCOUNT_REQUIRED`). Antes, quien conociera el PIN de una dueña podía crearse una cuenta de dueño con clave propia. **Consecuencia:** para gestionar desde la caja hay que cerrar sesión e ingresar con correo y clave.

**Ampliado el 2026-12-09:** con un cajero activo tampoco se **leen** el equipo (`GET /members`), las invitaciones (`GET /invitations`) y la auditoría (`GET /audit`): muestran correos y datos de personas, y quien conozca un PIN no debe verlos (403 `ACCOUNT_REQUIRED`). El negocio y los locales siguen consultables. La web muestra un aviso en `/equipo` y `/auditoria`.

### D6. PIN: formato y bloqueo

PIN de **4 a 6 dígitos**, sin repetidos (`1111`) ni seguidos (`1234`). Tras **5 intentos fallidos** **[Decidido]**:

- **A (recomendado):** queda bloqueado hasta que un dueño o administrador lo restablezca. Mientras tanto, la persona puede entrar con su correo y su clave.
- **B:** se desbloquea solo a los 15 minutos.

**Consecuencia de A:** probar PIN al azar deja de ser viable. Con B, alguien podría probar 5 PIN cada 15 minutos sin que nadie lo note.

### D7. Primer ingreso del dueño

- **Recomendado:** el negocio nace **sin locales y sin módulos activos**. Al entrar por primera vez, el dueño crea su primer local y elige los módulos en una pantalla de bienvenida.
- **Alternativa:** el operador crea el primer local y elige los módulos al dar de alta el negocio.

**Consecuencia:** con la recomendada, el operador nunca escribe datos del negocio (su rol de base de datos no tiene permiso sobre locales ni módulos), como pide `PRODUCT.md`.

### D8. Quién administra los locales

- **Recomendado:** solo el dueño crea, edita y desactiva locales (son ajustes del negocio, `settings.manage`).
- **Alternativa:** el administrador también edita los locales que tiene asignados.

**Consecuencia:** con la recomendada no hace falta un permiso nuevo en `@app/utils`.

### Ajustes menores de redacción a `CLAUDE.md` (sin efecto en el producto)

1. `MODULE_DISABLED (meta.module)`: el cuerpo de error no tiene `meta`; debe decir `details.module`.
2. La fase 8 llama `memberships` a las membresías de gimnasio; esa tabla ya es la de miembros del negocio. Propongo `membership_plans` y `customer_memberships` para la fase 8.
3. Si se aprueba D1-B, reemplazar la línea de la función `SECURITY DEFINER`.

---

## 1. Alcance

Entra: cuentas, sesiones, recuperación de clave, operador y alta de negocios, invitaciones, negocio y locales, miembros y roles, PIN y cambio de cajero, módulos, auditoría, correos por la cola, y conectar las pantallas `ingresar`, `invitacion`, `plataforma`, `equipo`, `ajustes` y `auditoria`.

No entra: segundo factor; vender (el PIN que autoriza descuentos se usa desde la fase 4); registro público; facturación de la plataforma; borrar cuentas de personas del equipo.

---

## 2. Roles de base de datos y permisos

### 2.1 Roles

| Rol | Uso | Cambios de la fase 1 |
| --- | --- | --- |
| `erp_owner` | Dueño del esquema; solo el paso de migraciones | Ninguno |
| `erp_app` | api y workers. Sin `BYPASSRLS`, sin ser dueño de nada | Pierde los permisos automáticos (D2 y sección 2.2) |
| `erp_platform` | Módulo del operador, `pnpm platform:create`, `pnpm business:create` y, más adelante, el enumerador de negocios | Recibe permisos tabla por tabla (sección 3) |
| `erp_lookup` | **Solo si se elige D1-A**: dueño de la función de invitaciones. `NOLOGIN` | Nuevo |

### 2.2 Cambios en `01-roles.sh` (T1.2)

**[Propuesto]**:

1. Quitar `ALTER DEFAULT PRIVILEGES … GRANT EXECUTE ON FUNCTIONS TO erp_app` **[Decidido en la auditoría]**. Se mantiene el `REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC` global.
2. **[Por aprobar D2]** Quitar también los `GRANT` automáticos de tablas y secuencias a `erp_app`. `pg_default_acl` queda solo con la revocación de `EXECUTE` a `PUBLIC`.
3. **Solo con D1-A:** crear `erp_lookup` y darle lo mínimo:

```sql
CREATE ROLE erp_lookup NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
GRANT USAGE ON SCHEMA public TO erp_lookup;          -- sin esto la función falla (verificado)
GRANT erp_lookup TO erp_owner WITH INHERIT FALSE, SET TRUE;  -- para ALTER FUNCTION … OWNER
```

Las pruebas de integración usan el mismo script, así que se actualizan solas.

### 2.3 Entornos ya creados

`01-roles.sh` solo corre con el volumen vacío. Todavía no hay ningún entorno real (la fase 0 no se desplegó), pero sí volúmenes de desarrollo y del stack local.

- Los puntos 1 y 2 **no exigen recrear nada**: la migración `0001_restrict_default_privileges.sql`, que corre como `erp_owner`, hace lo mismo sobre sus propios privilegios por defecto. En una base nueva no cambia nada (revocar algo que no existe no falla) y en una antigua la deja igual que una nueva. **[Verificado]**

```sql
ALTER DEFAULT PRIVILEGES FOR ROLE erp_owner IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM erp_app;
ALTER DEFAULT PRIVILEGES FOR ROLE erp_owner IN SCHEMA public REVOKE SELECT, INSERT, UPDATE, DELETE ON TABLES FROM erp_app;  -- D2
ALTER DEFAULT PRIVILEGES FOR ROLE erp_owner IN SCHEMA public REVOKE USAGE, SELECT ON SEQUENCES FROM erp_app;              -- D2
```

**Implementado en T1.2:** la migración usa `REVOKE ALL … FROM erp_app, erp_platform` sobre tablas, secuencias y funciones. Es un superconjunto de lo anterior: el `01-roles.sh` de la fase 0 nunca dio nada a `erp_platform`, pero así la migración no depende de qué privilegios exactos hubo y deja `pg_default_acl` como lo exige la comprobación 8 de la sección 2.6. Probado con un volumen creado por el `01-roles.sh` anterior (proyecto Compose desechable) y en una prueba de integración que reproduce esos privilegios.

- Con D1-A, `erp_owner` no puede crear roles: la migración de invitaciones empieza con un bloque que falla con un mensaje claro si `erp_lookup` no existe («recrea el volumen o ejecuta el SQL de la sección 2.2 como superusuario»). En desarrollo, lo simple es `pnpm infra:down` + borrar el volumen a mano. Con D1-B no hay nada que hacer.

### 2.4 `FORCE ROW LEVEL SECURITY` y `erp_owner`

Con `FORCE` y políticas solo para `erp_app` y `erp_platform`, `erp_owner` ve **0 filas** y no puede insertar **[Verificado]**. Es lo que queremos en el día a día; hay dos casos que resolver.

**Migraciones que rellenan datos [Propuesto].** Dentro de la misma migración (que es una sola transacción), quitar `FORCE` solo en la tabla que se rellena y volver a ponerlo antes de terminar:

```sql
ALTER TABLE stores NO FORCE ROW LEVEL SECURITY;
UPDATE stores SET … ;                      -- como dueño de la tabla, sin políticas
ALTER TABLE stores FORCE ROW LEVEL SECURITY;
```

Es atómico: si algo falla, `FORCE` nunca se quitó. `erp_app` no puede hacerlo (solo el dueño de la tabla) **[Verificado]**. Toma un bloqueo exclusivo de la tabla durante la migración, aceptable para este paso. Como red, **el migrador comprueba antes de cada `COMMIT`** que toda tabla con `business_id` (y `businesses`) siga con RLS activada, forzada y con política; si no, deshace la migración (T1.2). No se usan políticas para `erp_owner`: el dueño del esquema no debe ver datos por defecto.

**Búsqueda de invitaciones antes de conocer el negocio.**

- **D1-B (recomendada).** El token es `<businessId>.<secreto>`. La api valida que el primer trozo sea un UUID y busca `WHERE token_hash = sha256(secreto)` dentro de `TenantDb.run(businessId)`. Con otro negocio, 0 filas **[Verificado]**. No hay ninguna función `SECURITY DEFINER` en la fase.
- **D1-A.** La función debe pertenecer a `erp_lookup`, no a `erp_owner`: con `erp_owner` como dueña devuelve 0 filas por `FORCE` **[Verificado]**, y darle a `erp_owner` una política rompería el principio anterior. Migración:

```sql
CREATE POLICY lookup_by_token ON invitations FOR SELECT TO erp_lookup USING (true);
GRANT SELECT (id, business_id, token_hash, expires_at, accepted_at, revoked_at) ON invitations TO erp_lookup;
CREATE FUNCTION resolve_invitation(p_token_hash bytea)
  RETURNS TABLE (invitation_id uuid, business_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$ SELECT i.id, i.business_id FROM public.invitations i
        WHERE i.token_hash = p_token_hash AND i.accepted_at IS NULL
          AND i.revoked_at IS NULL AND i.expires_at > now() $$;
GRANT CREATE ON SCHEMA public TO erp_lookup;      -- ALTER OWNER lo exige (verificado)…
ALTER FUNCTION resolve_invitation(bytea) OWNER TO erp_lookup;
REVOKE CREATE ON SCHEMA public FROM erp_lookup;   -- …y se quita en la misma transacción
GRANT EXECUTE ON FUNCTION resolve_invitation(bytea) TO erp_app;
```

Así la función solo puede leer esas seis columnas de `invitations` **[Verificado]**.

### 2.5 Funciones: `EXECUTE`, `search_path` y lista permitida [Propuesto]

- Ninguna función de `public` es ejecutable por `PUBLIC`; `erp_app` y `erp_platform` reciben `GRANT EXECUTE` función por función. En la fase 1 **no necesitan ninguna** (con D1-A, solo `erp_app` sobre `resolve_invitation`).
- Las funciones de trigger no necesitan `EXECUTE` para dispararse: un trigger cuya función `erp_app` no puede ejecutar se dispara igual en sus `UPDATE` **[Verificado]**.
- Toda función creada por una migración fija `SET search_path = pg_catalog, pg_temp` y nombra las tablas con su esquema.
- Las políticas no llaman funciones propias: usan `nullif(current_setting('app.business_id', true), '')::uuid` en línea, para no tener que conceder `EXECUTE`.
- Lista permitida de funciones `SECURITY DEFINER`: **vacía** con D1-B; solo `public.resolve_invitation(bytea)`, de `erp_lookup` y con `search_path` fijo, con D1-A.

### 2.6 Ampliación de `verify-database.sql` (T1.2)

Se agregan estas comprobaciones (una línea por problema, como hoy):

1. `erp_app` y `erp_platform` sin `TRUNCATE`, `REFERENCES` ni `TRIGGER` en ninguna tabla.
2. Sin `USAGE` en el esquema `erp_migrations` para `erp_app` ni `erp_platform`.
3. `audit_log`: `erp_app` sin `UPDATE` ni `DELETE`; `erp_platform` solo con `INSERT`; existen los triggers que rechazan `UPDATE`, `DELETE` y `TRUNCATE`.
4. Toda política de una tabla de negocio es `TO erp_app`, `TO erp_platform` (o `TO erp_lookup` con D1-A), nunca `PUBLIC`, y si usa `current_setting` lo envuelve en `nullif`.
5. `businesses` (que no tiene `business_id`) con RLS activada, forzada y con política.
6. Funciones `SECURITY DEFINER` fuera de `pg_catalog` e `information_schema`: exactamente la lista permitida, con dueño y `search_path` esperados.
7. Ninguna función de `public` (salvo las de extensiones) ejecutable por `PUBLIC`.
8. `pg_default_acl` sin permisos a `erp_app` ni `erp_platform` (D2).
9. `erp_app` no puede insertar ni actualizar `users.is_platform_admin`, ni actualizar `businesses.status`.
10. `erp_platform` sin ningún permiso sobre `stores`, `member_pins`, `business_modules` ni tablas futuras; `SELECT` solo donde la sección 3 lo indica.

**Implementado en T1.2, con estas diferencias** (cada una probada en `apps/api/test/verify-database.int-spec.ts`):

- 1 también exige que no tengan `MAINTAIN` (privilegio de PostgreSQL 17+ que permite `VACUUM`, `REINDEX`, `LOCK TABLE`…), y `REFERENCES` cuenta también por columna.
- 2 exige además que no tengan `CREATE` en ningún esquema: las apps no crean objetos.
- 3: lo de `erp_platform` sobre `audit_log` lo cubre la lista permitida de la 10 (solo `INSERT`), para no repetir líneas. Los triggers se comprueban por evento (`BEFORE UPDATE`, `DELETE`, `TRUNCATE`, activados); que la función de verdad rechace el cambio lo prueba T1.4.
- 4 se aplica a toda política de nuestros esquemas, no solo a las de tablas de negocio, y también rechaza políticas para `erp_owner` (sección 2.4: el dueño no debe ver datos).
- 6: la lista permitida está vacía (D1-B), así que hoy basta con el nombre. Si algún día se agrega una función, su entrada debe comprobar también dueño y `search_path`.
- 7 abarca todos nuestros esquemas y también los `GRANT EXECUTE` a `erp_app` y `erp_platform` (regla de la sección 2.5: en la fase 1 no necesitan ninguno). Las funciones de extensiones (`btree_gist`) quedan fuera.
- 8 rechaza también permisos por defecto para `PUBLIC` y que falte la revocación global de `EXECUTE` de `01-roles.sh`.
- 9 agrega `UPDATE` de `users.active` (sección 3.2: solo lo cambia la plataforma). Las comprobaciones de tablas o columnas que todavía no existen no informan nada hasta que T1.3 las cree.
- 10 rechaza `DELETE` de `erp_platform` en toda tabla (la sección 3 no le da ninguno).
- La regla de RLS de las tablas de negocio está también en `apps/api/src/infra/database/rls-guard.ts`, que usan el migrador y las pruebas como `erp_app`. Son dos copias de la misma consulta: si cambia una, cambia la otra.

---

## 3. Modelo de datos

### 3.1 Convenciones [Propuesto]

- Claves `uuid PRIMARY KEY DEFAULT uuidv7()` (función nativa de PostgreSQL 18 **[Verificado]**; ordenada por tiempo, buena para índices).
- `created_at timestamptz NOT NULL DEFAULT now()` en todas; `updated_at` en las que cambian, fijado por la api en cada `UPDATE` (sin trigger, para no sumar funciones).
- `revision int NOT NULL DEFAULT 1` donde dos personas pueden editar lo mismo; el `UPDATE` es condicional (`WHERE revision = $n`) y suma 1; si no coincide, 409 `*_CHANGED`.
- Estados y listas cerradas como `text` con `CHECK`, no como `ENUM` (agregar un valor a un `ENUM` es más incómodo).
- Correos guardados ya normalizados: `CHECK (email = lower(btrim(email)) AND char_length(email) BETWEEN 3 AND 254 AND position('@' IN email) > 1)`.
- Hashes de tokens: `bytea` de 32 bytes (SHA-256), con `CHECK (octet_length(token_hash) = 32)`. Los tokens son 32 bytes aleatorios en base64url; SHA-256 basta porque no los elige una persona.
- Listas de roles: `text[]` con `CHECK (cardinality(roles) BETWEEN 1 AND 6 AND roles <@ ARRAY['owner','manager','cashier','stock','reception','professional'])`. La api las guarda ordenadas y sin repetidos.
- `store_ids uuid[] NOT NULL DEFAULT '{}'` (vacío = todos), con `CHECK (array_position(store_ids, NULL) IS NULL)`. Un arreglo no admite clave foránea: la api comprueba en la misma transacción, dentro del negocio, que cada id sea un local de ese negocio, y los locales **nunca se borran** (`erp_app` no tiene `DELETE` sobre `stores`), así que no quedan ids colgando. **[Propuesto]**, como dice `PRODUCT.md`.
- Política de negocio, siempre igual:

```sql
ALTER TABLE <t> ENABLE ROW LEVEL SECURITY;
ALTER TABLE <t> FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON <t> TO erp_app
  USING      (business_id = nullif(current_setting('app.business_id', true), '')::uuid)
  WITH CHECK (business_id = nullif(current_setting('app.business_id', true), '')::uuid);
```

Llamaré `ctx_business` a `nullif(current_setting('app.business_id', true), '')::uuid` y `ctx_user` a lo mismo con `app.user_id`.

### 3.2 Tablas globales (sin `business_id`, sin RLS)

**`users`**

| Columna | Tipo | Restricciones |
| --- | --- | --- |
| `id` | `uuid` | PK |
| `email` | `text` | `NOT NULL`, `UNIQUE`, normalizado |
| `name` | `text` | `NOT NULL`, 1 a 100 caracteres (`cleanLine`) |
| `password_hash` | `text` | Nulo hasta que la cuenta se activa (operador recién creado) |
| `password_changed_at` | `timestamptz` | |
| `email_verified_at` | `timestamptz` | Se fija al aceptar una invitación o usar un enlace por correo |
| `active` | `boolean` | `NOT NULL DEFAULT true`. Solo lo cambia la plataforma |
| `is_platform_admin` | `boolean` | `NOT NULL DEFAULT false` |
| `created_at`, `updated_at` | `timestamptz` | |

Permisos: `erp_app` `SELECT`; `INSERT (email, name, password_hash, password_changed_at, email_verified_at)`; `UPDATE (name, password_hash, password_changed_at, email_verified_at, updated_at)`. `erp_platform` `SELECT`; `INSERT (email, name, is_platform_admin)`; `UPDATE (is_platform_admin, active, updated_at)`. Nadie borra. Así `erp_app` **no puede** convertir a nadie en operador **[Verificado]**.

**`sessions`** (una fila por inicio de sesión, la «familia»)

| Columna | Tipo | Restricciones |
| --- | --- | --- |
| `id` | `uuid` | PK. Va como `sid` en el token de acceso |
| `user_id` | `uuid` | `NOT NULL`, FK `users` `ON DELETE CASCADE` |
| `created_at`, `last_used_at` | `timestamptz` | |
| `idle_expires_at` | `timestamptz` | `NOT NULL`; se corre al renovar |
| `absolute_expires_at` | `timestamptz` | `NOT NULL`; fijo desde el ingreso |
| `revoked_at` | `timestamptz` | |
| `revoked_reason` | `text` | `CHECK IN ('logout','reuse','password_changed','password_reset','user_deactivated')` |
| `acting_business_id`, `acting_store_id`, `acting_membership_id` | `uuid` | Cajero activo (D5). FK `(acting_business_id, acting_store_id)` → `stores (business_id, id)` y `(acting_business_id, acting_membership_id)` → `memberships (business_id, id)` |
| `acting_since` | `timestamptz` | |

`CHECK`: las cuatro columnas `acting_*` son todas nulas o todas no nulas. Índice `(user_id) WHERE revoked_at IS NULL`. Permisos: `erp_app` `SELECT, INSERT, UPDATE, DELETE` (la limpieza borra las vencidas).

Las claves foráneas desde esta tabla global hacia tablas con RLS forzada funcionan sin contexto de negocio, porque las comprobaciones de integridad no aplican RLS **[Verificado]**. Por eso la api **debe** validar dentro del negocio que la membresía y el local del cajero sean de ese negocio antes de guardarlos.

**`session_tokens`** **[Propuesto]**: `PRODUCT.md` pone el hash del refresh token en `sessions`; lo separo para guardar el historial de la familia y detectar el reuso de **cualquier** token anterior, no solo del último.

| Columna | Tipo | Restricciones |
| --- | --- | --- |
| `id` | `uuid` | PK |
| `session_id` | `uuid` | `NOT NULL`, FK `sessions` `ON DELETE CASCADE` |
| `token_hash` | `bytea` | `NOT NULL`, `UNIQUE`, 32 bytes |
| `created_at` | `timestamptz` | |
| `used_at` | `timestamptz` | Se fija al rotarlo; si llega otra vez, es reuso |

Índice `(session_id)`. Permisos: `erp_app` `SELECT, INSERT, UPDATE (used_at), DELETE`.

**`one_time_tokens`**

| Columna | Tipo | Restricciones |
| --- | --- | --- |
| `id` | `uuid` | PK |
| `user_id` | `uuid` | `NOT NULL`, FK `users` `ON DELETE CASCADE` |
| `purpose` | `text` | `CHECK IN ('password_reset','account_setup')` |
| `token_hash` | `bytea` | `NOT NULL`, `UNIQUE`, 32 bytes |
| `expires_at` | `timestamptz` | `NOT NULL` (24 h **[Decidido]**) |
| `used_at` | `timestamptz` | |
| `created_at` | `timestamptz` | |

Índice `(user_id, purpose) WHERE used_at IS NULL`. Permisos: `erp_app` `SELECT, INSERT, UPDATE (used_at), DELETE`; `erp_platform` `SELECT, INSERT, UPDATE (used_at)` (activación de operadores).

### 3.3 `businesses` (aislada por su `id`)

| Columna | Tipo | Restricciones |
| --- | --- | --- |
| `id` | `uuid` | PK |
| `name` | `text` | `NOT NULL`, 1 a 100 |
| `rut` | `text` | Nulo o `normalizeRut()`: `CHECK (rut ~ '^[1-9][0-9]{0,7}-[0-9K]$')`; el dígito verificador lo valida la api (400 `INVALID_RUT`). No es único |
| `status` | `text` | `NOT NULL DEFAULT 'active'`, `CHECK IN ('active','suspended')` |
| `status_changed_at` | `timestamptz` | |
| `created_by_user_id` | `uuid` | FK `users` (el operador) |
| `revision` | `int` | |
| `created_at`, `updated_at` | `timestamptz` | |

Políticas (RLS activada y forzada):

| Política | Rol | Comando | Condición |
| --- | --- | --- | --- |
| `tenant_isolation` | `erp_app` | todos | `id = ctx_business` |
| `member_read` | `erp_app` | `SELECT` | `ctx_business IS NULL AND id IN (SELECT business_id FROM memberships WHERE user_id = ctx_user AND active)` |
| `platform_all` | `erp_platform` | todos | `true` |

Permisos: `erp_app` `SELECT, UPDATE (name, rut, revision, updated_at)` (no cambia `status`). `erp_platform` `SELECT, INSERT (name, rut, created_by_user_id)`, `UPDATE (status, status_changed_at, revision, updated_at)`. Nadie borra (la baja de negocios no es de esta fase).

### 3.4 Tablas de un negocio

**`stores`**

| Columna | Tipo | Restricciones |
| --- | --- | --- |
| `id` | `uuid` | PK |
| `business_id` | `uuid` | `NOT NULL`, FK `businesses` |
| `name` | `text` | `NOT NULL`, 1 a 80 (`cleanLine`) |
| `name_key` | `text` | `NOT NULL`, `<> ''`. `nameKey(name)` calculado por la api |
| `address` | `text` | Nulo o hasta 200 |
| `timezone` | `text` | `NOT NULL DEFAULT 'America/Santiago'`, hasta 64; la api comprueba que sea una zona IANA (400 `INVALID_TIMEZONE`) |
| `active` | `boolean` | `NOT NULL DEFAULT true` |
| `revision`, `created_at`, `updated_at` | | |

`UNIQUE (business_id, id)` (destino de las claves compuestas), `UNIQUE (business_id, name_key)` (409 `STORE_NAME_TAKEN`; los inactivos conservan su nombre). Política `tenant_isolation`. `erp_app` `SELECT, INSERT, UPDATE (name, name_key, address, timezone, active, revision, updated_at)`. Sin `DELETE`. `erp_platform`: nada.

Los ajustes del local (`blockSaleWithoutStock`, `scaleBarcodeFormat`, …) se agregan como columnas en las fases que los usan; no se crea un `jsonb` vacío ahora **[Propuesto]**.

**`memberships`**

| Columna | Tipo | Restricciones |
| --- | --- | --- |
| `id` | `uuid` | PK |
| `business_id` | `uuid` | `NOT NULL`, FK `businesses` |
| `user_id` | `uuid` | `NOT NULL`, FK `users` |
| `roles` | `text[]` | Ver convenciones |
| `store_ids` | `uuid[]` | Ver convenciones |
| `active` | `boolean` | `NOT NULL DEFAULT true` |
| `deactivated_at` | `timestamptz` | |
| `revision`, `created_at`, `updated_at` | | |

`UNIQUE (business_id, user_id)`, `UNIQUE (business_id, id)`, índice `(user_id) WHERE active`.

| Política | Rol | Comando | Condición |
| --- | --- | --- | --- |
| `tenant_isolation` | `erp_app` | todos | `business_id = ctx_business` |
| `own_memberships` | `erp_app` | `SELECT` | `ctx_business IS NULL AND user_id = ctx_user` |
| `platform_owners` | `erp_platform` | `SELECT` | `'owner' = ANY (roles)` |

La condición `ctx_business IS NULL` hace que la lectura por persona **no se mezcle** con el contexto de un negocio: con negocio fijado solo se ven las membresías de ese negocio **[Verificado]**. `erp_app` `SELECT, INSERT, UPDATE (roles, store_ids, active, deactivated_at, revision, updated_at)`; `erp_platform` `SELECT`.

**`invitations`**

| Columna | Tipo | Restricciones |
| --- | --- | --- |
| `id` | `uuid` | PK |
| `business_id` | `uuid` | `NOT NULL`, FK `businesses` |
| `email` | `text` | Normalizado |
| `roles`, `store_ids` | | Ver convenciones |
| `token_hash` | `bytea` | `NOT NULL`, `UNIQUE`, 32 bytes (hash del secreto) |
| `expires_at` | `timestamptz` | `NOT NULL` (24 h) |
| `sent_count` | `int` | `NOT NULL DEFAULT 1` |
| `last_sent_at` | `timestamptz` | `NOT NULL` |
| `invited_by_user_id` | `uuid` | `NOT NULL`, FK `users` |
| `invited_by_name` | `text` | `NOT NULL` (copia; «Plataforma» si invitó el operador) |
| `accepted_at`, `accepted_user_id` | | FK `users`; ambos nulos o ambos no nulos |
| `revoked_at`, `revoked_by_user_id` | | |
| `created_at`, `updated_at` | | |

`CHECK (accepted_at IS NULL OR revoked_at IS NULL)`. `UNIQUE (business_id, id)`. **Una invitación abierta por correo y negocio:** `UNIQUE (business_id, email) WHERE accepted_at IS NULL AND revoked_at IS NULL` (409 `INVITATION_PENDING`; las vencidas siguen abiertas y se reenvían). Índice `(business_id, created_at DESC)`.

| Política | Rol | Comando | Condición |
| --- | --- | --- | --- |
| `tenant_isolation` | `erp_app` | todos | `business_id = ctx_business` |
| `platform_owner_invitations` | `erp_platform` | todos | `USING` y `WITH CHECK`: `'owner' = ANY (roles)` |
| `lookup_by_token` (solo D1-A) | `erp_lookup` | `SELECT` | `true` |

El operador solo ve y crea invitaciones de dueño **[Verificado]**. `erp_app` `SELECT, INSERT, UPDATE (token_hash, expires_at, sent_count, last_sent_at, accepted_at, accepted_user_id, revoked_at, revoked_by_user_id, updated_at)`; `erp_platform` `SELECT, INSERT, UPDATE (token_hash, expires_at, sent_count, last_sent_at, updated_at)`.

**`member_pins`**

| Columna | Tipo | Restricciones |
| --- | --- | --- |
| `business_id`, `store_id`, `membership_id` | `uuid` | PK compuesta. FK `(business_id, store_id)` → `stores`, `(business_id, membership_id)` → `memberships` |
| `pin_hash` | `text` | `NOT NULL` (argon2id) |
| `failed_attempts` | `smallint` | `NOT NULL DEFAULT 0`, `CHECK BETWEEN 0 AND 5` |
| `locked_at` | `timestamptz` | Con D6-A, bloqueado mientras no sea nulo |
| `created_at`, `updated_at` | | |

Índice `(business_id, membership_id)`. Política `tenant_isolation`. `erp_app` `SELECT, INSERT, UPDATE, DELETE` (restablecer = borrar). `erp_platform`: nada.

**`business_modules`**

| Columna | Tipo | Restricciones |
| --- | --- | --- |
| `business_id` | `uuid` | FK `businesses` |
| `module` | `text` | `CHECK IN ('inventory','pos','agenda')` |
| `enabled` | `boolean` | `NOT NULL` |
| `updated_at` | `timestamptz` | |
| `updated_by_user_id` | `uuid` | FK `users` |

PK `(business_id, module)`. Sin fila = desactivado. Política `tenant_isolation`. `erp_app` `SELECT, INSERT, UPDATE (enabled, updated_at, updated_by_user_id)`.

**`audit_log`** (T1.4)

| Columna | Tipo | Restricciones |
| --- | --- | --- |
| `id` | `uuid` | PK |
| `business_id` | `uuid` | FK `businesses`; nulo solo en eventos de plataforma sin negocio |
| `store_id` | `uuid` | FK `(business_id, store_id)` → `stores`; nulo si no aplica |
| `at` | `timestamptz` | `NOT NULL DEFAULT now()` |
| `actor_kind` | `text` | `CHECK IN ('member','platform','system')` |
| `actor_user_id` | `uuid` | Sin FK (la historia no debe impedir anonimizar) |
| `actor_name` | `text` | `NOT NULL`, copia |
| `authorized_by_user_id`, `authorized_by_name` | | Ambos nulos o ambos no nulos |
| `action` | `text` | `NOT NULL`, `CHECK (action ~ '^[a-z_]+(\.[a-z_]+)+$')` |
| `entity` | `text` | `NOT NULL` |
| `entity_id` | `uuid` | |
| `before`, `after` | `jsonb` | Solo campos permitidos (sección 10) |
| `reason` | `text` | Hasta 500 |
| `request_id` | `text` | Hasta 64 |

`CHECK (store_id IS NULL OR business_id IS NOT NULL)`. Índices: `(business_id, at DESC, id DESC)`, `(business_id, store_id, at DESC, id DESC) WHERE store_id IS NOT NULL`, `(business_id, entity, entity_id, at DESC)`.

| Política | Rol | Comando | Condición |
| --- | --- | --- | --- |
| `tenant_read` | `erp_app` | `SELECT` | `business_id = ctx_business` |
| `tenant_insert` | `erp_app` | `INSERT` | `WITH CHECK (business_id = ctx_business)` |
| `platform_insert` | `erp_platform` | `INSERT` | `WITH CHECK (actor_kind IN ('platform','system'))` (cambio de la revisión de seguridad: la plataforma no puede firmar como un miembro) |

Permisos: `erp_app` solo `SELECT, INSERT`; `erp_platform` solo `INSERT`. Una función `audit_log_reject_change()` (sin `EXECUTE` para nadie, `search_path` fijo) en triggers `BEFORE UPDATE OR DELETE … FOR EACH ROW` y `BEFORE TRUNCATE … FOR EACH STATEMENT` rechaza cambios incluso del dueño de la tabla **[Verificado]**. Importante: con solo permiso de `INSERT`, `INSERT … RETURNING` **falla** **[Verificado]**; `AuditService.record` no usa `RETURNING`.

---

## 4. Orden de las migraciones

Una preocupación por archivo; cada tabla con su política y sus permisos en la misma migración.

| N.º | Archivo | Tarea | Contenido |
| --- | --- | --- | --- |
| 0001 | `0001_restrict_default_privileges.sql` | T1.2 | Sección 2.3 |
| 0002 | `0002_create_users.sql` | T1.3 | `users` |
| 0003 | `0003_create_businesses.sql` | T1.3 | `businesses` con `tenant_isolation` y `platform_all` |
| 0004 | `0004_create_stores.sql` | T1.3 | `stores` |
| 0005 | `0005_create_memberships.sql` | T1.3 | `memberships` y la política `member_read` de `businesses` (depende de esta tabla) |
| 0006 | `0006_create_invitations.sql` | T1.3 | `invitations` (con D1-A, también el rol, la política y la función) |
| 0007 | `0007_create_member_pins.sql` | T1.3 | `member_pins` |
| 0008 | `0008_create_business_modules.sql` | T1.3 | `business_modules` |
| 0009 | `0009_create_sessions.sql` | T1.3 | `sessions` y `session_tokens` (las FK del cajero necesitan 0004 y 0005) |
| 0010 | `0010_create_one_time_tokens.sql` | T1.3 | `one_time_tokens` |
| 0011 | `0011_create_audit_log.sql` | T1.4 | `audit_log`, función y triggers |

T1.4 y T1.5 corren en paralelo: si T1.5 necesita una columna nueva, va en una migración posterior a 0011 (los números no se reordenan).

**Implementado en T1.3 (0002 a 0010):** como la sección 3. Precisiones, ninguna cambia una decisión:

- `business_modules` lleva además `created_at`, por la convención de la sección 3.1 (su tabla no la listaba); `updated_by_user_id` admite nulo.
- Las restricciones que la api tendrá que traducir a un código tienen nombre estable: `users_email_key`, `stores_business_id_name_key_key` (`STORE_NAME_TAKEN`), `invitations_open_email_key` (`INVITATION_PENDING`), `memberships_business_id_user_id_key` (`ALREADY_MEMBER`).
- `apps/api/src/infra/database/access-tables.int-spec.ts` compara los permisos columna por columna y la lista de políticas con la sección 3: una migración que cambie algo de estas tablas actualiza también esa prueba.

**Por resolver en T1.6** (se detectó al implementar; el esquema quedó como está aprobado):

- `invitations.invited_by_user_id` es `NOT NULL`, pero `pnpm business:create <name> <owner-email>` corre sin una persona ingresada. Hay que decidir si el comando identifica a un operador existente (por ejemplo, con una opción) o si una migración posterior admite nulo en las invitaciones de la plataforma.
- `users.name` es obligatorio y `pnpm platform:create <email>` solo recibe el correo: el comando necesita un nombre provisorio, que la activación reemplaza.
- `erp_platform` solo ve membresías de dueño, así que al reinvitar no puede saber si el correo ya es miembro con otro rol. La aceptación lo rechaza con `ALREADY_MEMBER` (sección 7.2): en un negocio sin dueño activo, esa persona no podría pasar a dueño por esta vía.

- `invitations_open_email_key` cuenta las invitaciones abiertas de cualquier rol, pero `erp_platform` solo ve las de dueño: al reinvitar como dueño a un correo con una invitación abierta de otro rol, el `INSERT` choca con una fila que no puede ver. Sin cambiar el esquema, T1.6 responde 409 `INVITATION_PENDING` sin `invitationId` (la resuelve el dueño del negocio o vence y se reenvía). Si el negocio no tiene dueño activo, queda para decidir.

**Resuelto para T1.6** (sin cambiar el esquema ni agregar migraciones):

- `pnpm business:create <name> <owner-email> [--operator <email>]`: `invited_by_user_id` es el operador indicado. Sin `--operator` se usa el único operador activo; si no hay ninguno o hay varios, el comando falla y lo explica.
- `pnpm platform:create <email>`: el nombre provisorio es «Operador» y la activación lo reemplaza.
- Reinvitar como dueño a un correo con una invitación abierta de otro rol: 409 `INVITATION_PENDING` sin `invitationId`. Siguen **por decidir** los casos de un negocio sin dueño activo (los dos de arriba).

---

## 5. `TenantDb` y contextos de base de datos (T1.2)

**[Propuesto]**, sobre `pg` y los pools ya existentes:

```ts
interface Tx { query<R>(text: string, params?: unknown[]): Promise<{ rows: R[]; rowCount: number }> }

class TenantDb {                                   // pool erp_app
  run<T>(businessId: string, fn: (tx: Tx) => Promise<T>): Promise<T>;   // fija app.business_id
  runAsUser<T>(userId: string, fn: (tx: Tx) => Promise<T>): Promise<T>; // fija solo app.user_id
  runGlobal<T>(fn: (tx: Tx) => Promise<T>): Promise<T>;                 // sin contexto: users, sessions, tokens
}
class PlatformDb { run<T>(fn: (tx: Tx) => Promise<T>): Promise<T> }   // pool erp_platform, max 3
```

- Cada `run` toma una conexión, `BEGIN`, `SELECT set_config('app.business_id', $1, true)` (local a la transacción), ejecuta `fn`, `COMMIT`; ante un error, `ROLLBACK` y, si el `ROLLBACK` falla, devuelve la conexión al pool como rota (`release(err)`).
- Valida que el id sea un UUID antes de fijarlo (un texto inválido daría error de conversión en la política).
- **Nunca** fija `app.business_id` y `app.user_id` a la vez: la lectura por persona solo existe sin negocio.
- Tras la transacción, la conexión vuelve al pool con la variable en `''`, no en `NULL` **[Verificado]**: por eso las políticas usan `nullif`. Sin contexto, todas las tablas de negocio devuelven 0 filas **[Verificado]**.
- Los repositorios reciben `(tx, businessId, …)` y además filtran por `business_id` **[Decidido]**. Encolar trabajos se hace **después** del `COMMIT`.
- Variables nuevas de la api: `DATABASE_URL_PLATFORM` (T1.2; validada con el usuario `erp_platform`), `APP_URL` y `JWT_ACCESS_SECRET` (T1.5). También van en `compose.yaml`.
- **Implementado en T1.2:** los dos pools se crean y se cierran juntos (en paralelo, con el mismo plazo) como un solo recurso `postgres` de la api: con un plazo más en serie, el apagado ya no cabría en `SHUTDOWN_DEADLINE_MS` (9 s). `/api/health` no consulta el pool de `erp_platform`. `Tx.query` deja de servir cuando termina la transacción (evita usarla fuera de su contexto), y `TenantDb.run` con un id que no es UUID falla antes de pedir una conexión (`InvalidContextIdError`).

Las cuatro pruebas de `CLAUDE.md` (T1.2) corren como `erp_app` contra PostgreSQL real; como todavía no hay tablas de negocio, usan una tabla de prueba creada por la prueba, más la iteración sobre `pg_class` que también cubre `businesses`.

---

## 6. Sesiones, cookies, CSRF y límites (T1.5)

### 6.1 Tokens y cookies

| Cookie | Contenido | Atributos |
| --- | --- | --- |
| `__Host-erp_at` | JWT HS256 (`JWT_ACCESS_SECRET`, ≥ 32 caracteres), 15 min. Claims: `sub` (usuario), `sid` (sesión), `iat`, `exp`. El algoritmo se fija al verificar | `HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=900`, sin `Domain` **[Decidido]** |
| `erp_rt` | Token opaco de 32 bytes en base64url; en la base solo su SHA-256 | `HttpOnly; Secure; SameSite=Strict; Path=/api/auth` **[Decidido]**; `Max-Age` hasta el vencimiento absoluto |

- **El token de acceso no lleva roles ni negocios [Propuesto].** En cada solicitud con sesión la api lee la fila de `sessions` (una consulta por clave primaria, junto a `users.active`): si está revocada, vencida o la persona está desactivada, responde 401 `UNAUTHENTICATED`. Así cerrar sesión, cambiar la clave o desactivar a alguien corta el acceso **al instante**, no a los 15 minutos. Los roles se leen en cada solicitud de negocio (sección 8).
- Duraciones: acceso 15 min **[Decidido]**; renovación según **D4** (recomendado: 7 días sin uso, 30 días máximo).
- `Secure` también en desarrollo: Chrome 158, Edge 158, Chromium 159 y Firefox 159 (Playwright) aceptan estas dos cookies, con el prefijo incluido, en `http://localhost` y `http://127.0.0.1` **[Verificado, 2026-12-03]**. El WebKit 27.2 de Playwright en Windows no guarda ninguna cookie `Secure` por HTTP (tampoco con los nombres anteriores) y sí las guarda por HTTPS: ahí solo se puede ingresar con el stack local. **[Sin verificar en Safari]**.
- **Prefijo `__Host-` [Aprobado el 2026-12-03]:** el navegador solo acepta la cookie de acceso con `Secure`, `Path=/` y sin `Domain`, así que un subdominio (por ejemplo, `media.`) no puede fijarla. `erp_rt` no puede llevarlo porque su `Path` es `/api/auth`: un subdominio todavía podría fijar una cookie con ese nombre (ver «Hallazgos abiertos»).
- **Al desplegar el cambio de nombre:** la api deja de leer `erp_at`. La primera solicitud de cada sesión abierta responde 401 `UNAUTHENTICATED` y la web la renueva sola con `erp_rt`; nadie vuelve a escribir su clave, y la sesión conserva su id, sus vencimientos y su cajero activo. Un cliente que solo tenga la cookie de acceso, sin `erp_rt`, tiene que ingresar de nuevo. La cookie `erp_at` que quede no se borra: vence sola en 15 minutos como máximo. Volver a la versión anterior produce la misma renovación.

### 6.2 Ingreso, renovación y cierre

- **Ingreso:** se busca la cuenta por correo normalizado; si no existe, está desactivada o no tiene clave, se verifica igual contra un hash ficticio (mismo tiempo de respuesta) y se responde 401 `INVALID_CREDENTIALS`, siempre con el mismo mensaje. Si es correcta: nueva fila en `sessions` y en `session_tokens`, cookies y `MeResponse`.
- **Renovación** (`POST /api/auth/refresh`), en una transacción: busca el hash con `FOR UPDATE`.
  - No existe → 401.
  - Ya usado (`used_at`) → **reuso**: revoca la sesión entera (`reuse`) y responde 401 **[Decidido]**.
  - Sesión revocada o vencida → 401.
  - Si no: marca `used_at`, inserta el token nuevo, corre `idle_expires_at` y `last_used_at`, y emite cookies nuevas.
  Todos los fallos responden el mismo 401 `UNAUTHENTICATED` y borran las cookies.
- **Varias pestañas [Propuesto]:** si dos pestañas renuevan a la vez con el mismo token, la segunda parecería un robo. Se evita en la web sin relajar la regla: `lib/api.ts` renueva dentro de `navigator.locks.request('erp-refresh', …)` (Web Locks API, disponible en todos los navegadores desde 2022 y coordinada entre pestañas del mismo origen, [MDN](https://developer.mozilla.org/en-US/docs/Web/API/Web_Locks_API)); al obtener el candado reintenta primero la solicitud original, porque otra pestaña pudo haber renovado.
- **Cierre:** revoca la sesión (por la cookie `erp_rt` o por el `sid`), borra ambas cookies y responde 204 aunque no hubiera sesión.
- **Limpieza:** un trabajo diario de la cola `schedule` borra sesiones vencidas hace más de 30 días y tokens de un solo uso vencidos (T1.5 o T1.7).

### 6.3 Claves [Propuesto]

- argon2id con el mínimo de OWASP: **19 MiB de memoria, 2 iteraciones, paralelismo 1** ([OWASP Password Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)). Los parámetros quedan dentro del hash, así que se pueden subir después.
- La clave se normaliza a NFKC antes de calcular el hash. Largo según **D3** y hasta 128; se rechazan las de una lista de contraseñas comunes y las iguales al correo o al nombre (400 `WEAK_PASSWORD` con `details.reason`). La lista se guarda como archivo de datos en la api (fuente y licencia por definir en T1.5).
- Cambiar la clave exige la actual (403 `CURRENT_PASSWORD_INVALID`), revoca las **demás** sesiones y rota la propia.

### 6.4 CSRF y proxy [Decidido, concretado]

- `app.set('trust proxy', 1)`: un salto (Caddy en producción; el proxy de Nitro en desarrollo).
- En `POST`, `PUT`, `PATCH` y `DELETE`, también en rutas públicas (evita forzar un ingreso desde otro sitio): `Origin` debe ser exactamente el origen de `APP_URL`. Si falta `Origin`, se acepta solo con `Sec-Fetch-Site: same-origin`. Si no, 403 `ORIGIN_NOT_ALLOWED`.
- Los cuerpos deben ser `application/json` (415 `UNSUPPORTED_MEDIA_TYPE`): un formulario de otro sitio no puede enviar JSON sin un preflight. La excepción son las rutas declaradas como imagen (`body: 'image'`, fase 2, D18), que aceptan solo `image/jpeg`, `image/png` e `image/webp`: esos tipos también exigen un preflight. `multipart/form-data` no se acepta.
- **[Sin verificar; T1.5]** que el `devProxy` de Nitro conserve `Origin` y agregue `X-Forwarded-For`.

### 6.5 Límites de solicitudes [Propuesto]

Contadores de ventana fija en Valkey (`INCR` + `PEXPIRE … NX`), prefijo `throttle:`. Si la clave incluye un correo, se guarda su SHA-256, nunca el correo. Al superarse: 429 `TOO_MANY_REQUESTS`, cabecera `Retry-After` y `details.retryAfterSeconds`.

| Ruta | Límite |
| --- | --- |
| Por defecto | 300 por minuto por IP y ruta **[Decidido]** |
| `GET /api/health` | 60 por minuto por IP; el aviso de dependencia caída se registra como mucho una vez por minuto por dependencia |
| `POST /auth/login` | 10 por 15 min por correo y 30 por 15 min por IP |
| `POST /auth/refresh` | 60 por minuto por IP |
| `POST /auth/password-reset/request` | 3 por hora por correo y 10 por hora por IP |
| `…/preview` y `…/confirm` de recuperación e invitaciones | 20 por 15 min por IP |
| `POST /auth/password` y `PUT …/pin` | 5 por 15 min por persona |
| `POST …/cashier` (cambio de cajero) | 20 por 15 min por sesión, además del bloqueo del PIN |
| Crear o reenviar invitaciones | 30 por hora por negocio |

Si Valkey no responde: las rutas de `/api/auth` y de PIN fallan cerradas (503 `SERVICE_UNAVAILABLE`); las demás dejan pasar y registran un aviso.

### 6.6 Implementado en T1.5

Como las secciones 6 y 8. Precisiones y diferencias:

- **Orden en cada solicitud:** `X-Request-Id`, `Origin` y tipo, límite por IP (cambio **aprobado el 2026-12-03**; antes el límite iba primero), sesión, plataforma o `account`, límite por persona, lectura del cuerpo, límite por correo y controlador. El cuerpo ya no se lee para toda la aplicación: lo lee cada ruta que cambia algo, después de los controles. El límite por correo necesita el cuerpo, así que va al final.
- **Límites:** `password` aplica además el límite general por IP (300 por minuto), que frena a quien no tiene sesión. Cada intento cuenta, también los correctos, salvo los que se rechazan por `Origin` o tipo de contenido: esos responden 403 o 415 sin tocar ningún contador, aunque la IP ya esté bloqueada o Valkey no responda. Así otro sitio abierto en un local no puede agotar el límite de ingreso de esa IP. El contador tiene un plazo propio de 1 s; con Valkey congelado `/api/health` tarda hasta 3 s (el healthcheck de Compose admite 5). Solo están definidos los límites que ya tienen ruta.
- **Fallo cerrado:** lo decide el prefijo `/auth/`, así que también `logout` y `me` responden 503 sin Valkey. Mientras tanto no se puede cerrar la sesión desde la web. `/api/health` queda sin límite en esa caída; su aviso y el del contador se escriben a lo más una vez por minuto.
- **Tipo de contenido:** una solicitud sin cuerpo y sin `Content-Type` es válida (`refresh` y `logout`).
- **Renovación:** en vez de `SELECT … FOR UPDATE` del token, bloquea la fila de la sesión y marca el token con `UPDATE … WHERE used_at IS NULL`. Todo bloquea primero la sesión, para que la renovación y el cambio de clave no se traben entre sí. Una cuenta que se encuentra desactivada al renovar revoca su sesión (`user_deactivated`). `erp_platform` no tiene permisos sobre `sessions`: quien implemente la desactivación de cuentas decide cómo revocarlas en el momento (hoy el acceso se corta igual en la siguiente solicitud).
- **Ingreso y cambio de clave a la vez:** al crear la sesión se vuelve a leer la cuenta con `FOR SHARE`, y al cambiar la clave con `FOR NO KEY UPDATE`. Así una sesión no nace de una clave que se está cambiando.
- **Cambio de clave:** la sesión propia conserva su id y rota el token de renovación. Un token de acceso ya copiado de **esa** sesión sirve hasta que vence (15 minutos como máximo); los de las demás se cortan al instante.
- **Cajero activo (hasta T1.10):** `session: account` responde `ACCOUNT_REQUIRED` y las rutas de plataforma, 404. `/auth/me` responde 403 `CASHIER_SWITCH_REQUIRED`: todavía no se puede describir al cajero y responder `acting: null` sería falso. Nada fija `acting_*` en esta tarea.
- **Rutas `business`:** el tipo está preparado, pero `registerRoutes` rechaza toda ruta que lo use, igual que cualquier política incompleta, mezclada o desconocida.
- **Claves:** «contiene la identidad» solo rechaza la clave **igual** al correo o al nombre (sin mayúsculas ni espacios de más). La lista de claves comunes (`common-passwords.ts`) es propia y corta, más la detección de repeticiones (trozos de hasta 4 caracteres) y secuencias. **Por decidir:** una fuente más amplia y su licencia, antes de tener usuarios reales.
- **Hecho en T1.7:** la limpieza diaria de sesiones y tokens vencidos (sección 7.7). `session_tokens` crece una fila por renovación hasta que se borra su sesión.
- **Límites por IP:** cada dirección IPv6 cuenta por separado (no se agrupa por `/64`).
- **Proxy de Nitro [Verificado con la web en desarrollo y un servidor de eco]:** conserva `Origin`, `Host`, `Cookie`, `Sec-Fetch-Site` y los dos `Set-Cookie`, y agrega `X-Forwarded-For` si falta. Si el cliente ya lo envía, **lo deja pasar sin agregar nada**: en desarrollo la IP se puede falsificar. En producción la api solo se alcanza por Caddy. **[Sin verificar]** que Caddy reemplace un `X-Forwarded-For` enviado por el cliente (es su comportamiento documentado sin `trusted_proxies`); conviene que T1.14 lo compruebe en el humo.

---

## 7. Flujos

### 7.1 Operador

- **`pnpm platform:create <email>`** (T1.6): proceso de una vez en la imagen de la api, con `DATABASE_URL_PLATFORM`. Si la cuenta no existe, la crea sin clave con `is_platform_admin = true`; si existe, solo marca el indicador. Crea un `one_time_token` `account_setup`, encola el correo y registra `platform.admin_granted` (sin negocio). Repetirlo no duplica nada.
- **Alta de negocio** (`POST /api/platform/businesses` o `pnpm business:create <name> <owner-email>`), en una transacción de `PlatformDb`: inserta `businesses`, la invitación de dueño (`roles = {owner}`, `store_ids = {}`, `invited_by_name = 'Plataforma'`) y la auditoría `business.created` e `invitation.created` (`actor_kind = 'platform'`, `actor_name = 'Plataforma'`). Después del `COMMIT`, encola el correo. Con D7, el negocio nace sin locales ni módulos.
- **Suspender / reactivar:** `UPDATE … SET status = … WHERE id = $1 AND status = <esperado>`; 0 filas → 404 si no existe o 409 `INVALID_TRANSITION`. Suspender exige motivo (400 `REASON_REQUIRED`). Auditoría con el motivo. El negocio suspendido sigue legible: sus rutas de escritura responden 403 `BUSINESS_SUSPENDED`.
- **Reinvitar al dueño:** si hay una invitación de dueño abierta para ese correo, se reenvía (token nuevo); si no, se crea otra.
- El operador **no** tiene permisos sobre locales, módulos, PIN ni sobre la lectura de la auditoría, ni sobre ninguna tabla futura sin un `GRANT` explícito **[Verificado para `stores`]**.

### 7.2 Invitación (con D1-B)

1. Crear (dueño o administrador): valida roles (`assignableRoles`) y locales (de sus locales, si el administrador está limitado). Ya es miembro activo → 409 `ALREADY_MEMBER`; invitación abierta → 409 `INVITATION_PENDING` (`details.invitationId`). Token `<businessId>.<secreto>`; se guarda el hash del secreto. Auditoría. Después del `COMMIT`, correo con `APP_URL/invitacion#token=…`: el token va en el **fragmento**, que el navegador no envía al servidor ni en `Referer`.
2. Reenviar: token nuevo (el anterior deja de servir), `expires_at` a 24 h, `sent_count + 1`. Revocar: `revoked_at`.
3. Vista previa (`POST /api/auth/invitations/preview`): busca en el negocio del token; responde el nombre del negocio, el correo, los roles, los locales y si la cuenta ya existe. Token desconocido o mal formado → 404 `INVITATION_NOT_FOUND`; vencida, aceptada o revocada → 410 `INVITATION_UNAVAILABLE` con `details.reason`.
4. Aceptar, en una transacción dentro del negocio del token: invitación con `FOR UPDATE`; negocio suspendido → 403 `BUSINESS_SUSPENDED`.
   - Cuenta nueva: exige nombre y clave nueva; crea `users` con `email_verified_at`.
   - Cuenta existente: exige **su clave actual** (401 `INVALID_CREDENTIALS` si no coincide o está desactivada); no se cambia nada de la cuenta.
   - Membresía: si existe inactiva, se reactiva con los roles y locales de la invitación; si existe activa, 409 `ALREADY_MEMBER`; si no, se crea.
   - Marca la invitación aceptada, registra `member.joined`, crea la sesión y responde `MeResponse` con cookies.

### 7.3 Recuperación de clave y activación de operadores

1. `POST …/password-reset/request {email}` responde **siempre 202**. Si la cuenta existe y está activa: marca como usados los enlaces anteriores sin usar, crea uno nuevo (`password_reset`, 24 h) y encola el correo `APP_URL/recuperar#token=…`.
2. `…/preview {token}`: devuelve el propósito, el correo y si hay que pedir el nombre (activación de un operador). Enlace inválido, vencido o usado → 410 `RESET_LINK_INVALID`.
3. `…/confirm {token, password, name?}`: valida la clave, guarda el hash, marca el enlace usado, fija `email_verified_at` si faltaba y **revoca todas las sesiones** de la persona. Responde 204; la persona ingresa de nuevo.

### 7.4 PIN y cambio de cajero (T1.10)

- **Fijar el PIN propio** (`PUT …/stores/:storeId/pin`): lo hace cada persona desde su propia sesión, con su clave (403 `CURRENT_PASSWORD_INVALID`); no se permite con un cajero activo (403 `ACCOUNT_REQUIRED`). Formato según D6 (400 `WEAK_PIN`). Hash argon2id. Reinicia los intentos. Auditoría `member_pin.set`.
- **Restablecer el PIN de otra persona** (`DELETE …/members/:membershipId/pin`, quien tenga `members.manage` en ese local, con su cuenta: no con un cajero activo): borra la fila; la persona debe fijar uno nuevo. `member_pin.reset`.
- **Cambiar de cajero** (`POST …/stores/:storeId/cashier {membershipId, pin}`): la membresía debe estar activa, tener acceso al local y un PIN ahí (409 `PIN_NOT_SET`). En una transacción: `SELECT … FROM member_pins … FOR UPDATE`; bloqueado → 423 `PIN_LOCKED`; incorrecto → suma un intento y responde 403 `INVALID_PIN` con `details.attemptsLeft`; al quinto fallo fija `locked_at` y registra `member_pin.locked` (el actor es la persona que abrió la sesión). Correcto → intentos a 0 y la sesión guarda el cajero activo. El bloqueo de fila impide que dos intentos simultáneos se salten el conteo.
- **Efecto en la sesión (D5-A):** mientras hay cajero activo, la identidad efectiva es la del cajero, solo para ese negocio y ese local. Otras rutas de negocio o de local → 404; rutas de plataforma → 404; acciones de la cuenta (cambiar la clave, fijar el PIN propio) y los cambios de gestión del negocio (invitaciones, miembros, PIN ajenos, negocio, locales y módulos) → 403 `ACCOUNT_REQUIRED`; consultarlos sigue según el rol del cajero. Si el cajero deja de ser válido (membresía desactivada, sin acceso al local, local inactivo), las rutas del negocio responden 403 `CASHIER_SWITCH_REQUIRED` hasta que alguien entre con su PIN; **nunca** se vuelve sola a los permisos de quien abrió la sesión.
- El PIN no reemplaza la clave para nada más **[Decidido]**. Desde la fase 4 se usará además para autorizar descuentos y devoluciones, con la misma verificación y el mismo bloqueo.

### 7.5 Miembros (T1.9)

- Ver el equipo: `members.manage`. Un administrador limitado a ciertos locales ve a quienes tienen acceso a alguno de ellos (incluidos los que tienen todos), y a los dueños solo para leer.
- Cambiar roles, locales o estado: nadie cambia su propia membresía (403 `MEMBER_SELF_CHANGE`); un administrador no toca a un dueño ni asigna `owner` (403 `FORBIDDEN_ROLE`) ni locales fuera de los suyos. Concurrencia: `SELECT … FROM businesses WHERE id = $1 FOR NO KEY UPDATE` al inicio, cambio condicional por `revision` (409 `MEMBER_CHANGED`), y al final cuenta de dueños activos ≥ 1 (409 `LAST_OWNER`). Dos cambios simultáneos se serializan en el bloqueo del negocio.
- Desactivar no borra nada: corta el acceso a ese negocio en la siguiente solicitud y anula un cajero activo con esa membresía.

### 7.6 Negocio, locales y módulos (T1.8, T1.11)

- Locales según D8. Desactivar el último local activo → 409 `LAST_STORE`.
- Módulos: `PUT …/modules/:module {enabled}` (dueño) hace un *upsert* y registra `module.enabled` o `module.disabled`.
- Primer ingreso (D7): si el negocio no tiene locales, la web lleva al dueño a la bienvenida («Crea tu primer local» y módulos); a quien no es dueño le muestra «Tu negocio aún no está configurado».

---

### 7.7 Implementado en T1.6 y T1.7

Como las secciones 7.1 a 7.3, 9.1, 9.2, las invitaciones de 9.3, 10 y 11. Sin migraciones ni cambios en los contratos de `@app/types`. Precisiones y diferencias:

**Operador (T1.6)**

- **`platform:create` solo envía el enlace si la cuenta no tiene clave** (la sección 7.1 lo creaba siempre). Una cuenta que ya la tiene solo queda marcada como operador: un enlace que además cambia su clave no hace falta. Repetirlo con la cuenta sin activar deja sin efecto el enlace anterior y envía otro; no repite la auditoría. Una cuenta desactivada se rechaza.
- `platform.admin_granted` se registra con `actor_name = 'Plataforma'` y sin `actor_user_id` (el comando no tiene una persona ingresada). En un alta por comando, el autor es el operador resuelto y `request_id` queda nulo.
- `GET /platform/businesses?q=` busca sin mayúsculas ni tildes con `translate()` (la ñ es otra letra), sin la extensión `unaccent`.
- En la imagen de la api: `docker compose -f compose.yaml -f compose.prod.yaml exec api node --enable-source-maps dist/cli/platform-create.js <email>` y `… dist/cli/business-create.js "<name>" <owner-email> [--operator <email>]`. Usan solo `DATABASE_URL_PLATFORM`, `VALKEY_URL` y `APP_URL`. Si no se puede encolar, el cambio queda guardado, el comando lo avisa y termina con código 0.

**Invitaciones (T1.7)**

- Administrador limitado a ciertos locales: invitar sin locales («todos») responde 403 `FORBIDDEN_ROLE` y con un local ajeno, 404 `STORE_NOT_FOUND`. Solo ve y gestiona las invitaciones cuyos locales están todos dentro de los suyos; las demás responden 404 `INVITATION_NOT_FOUND`, y `INVITATION_PENDING` sobre una de ellas va sin `invitationId`.
- Reenviar o revocar una invitación con el rol `owner` exige ser dueño (403 `FORBIDDEN_ROLE`).
- El correo de un reenvío nombra a quien reenvía («Plataforma» si es el operador); `invitedByName` sigue siendo quien invitó.
- El límite de 30 por hora es **un solo contador por negocio** para crear y reenviar. Cuenta cada intento autorizado (también los que terminan en error) y no incluye las invitaciones de dueño que hace el operador. Solo se cuenta después de autorizar el acceso al negocio.
- Las entradas de auditoría de invitaciones no llevan `store_id`: solo las ve el dueño.
- Aceptar con una cuenta existente que no tiene clave (un operador sin activar) responde 401: primero tiene que activarla o recuperar la clave.

**Recuperación y correos (T1.7)**

- `POST /auth/password-reset/request` responde 202 **antes** de buscar la cuenta, así tampoco la demora dice si existe. Un error posterior queda en el log.
- `nameRequired` es `true` solo con un enlace `account_setup` de una cuenta sin clave. Si un operador sin activar usa en cambio un enlace de recuperación, conserva el nombre «Operador».
- La api encola solo con Valkey conectado y espera 2 s; si no, `not_queued`. Si el plazo vence con la conexión viva, el correo aún podría salir.
- El `Message-ID` sale del `jobId`: repetir un trabajo repite el mismo mensaje. Un fallo de SMTP se guarda solo como código y respuesta numérica, porque el texto del servidor repite el destinatario.
- Con usuario y clave SMTP y sin `SMTP_SECURE=true` se exige STARTTLS. `compose.yaml` exige `SMTP_HOST`, `SMTP_PORT` y `MAIL_FROM` en el `.env`. `env-init.sh` no cambió: copia los valores de Mailpit de `.env.example`.
- Limpieza: cola `schedule`, trabajo `session-cleanup`, todos los días a las 04:00 de Chile. Borra las sesiones que vencieron **o se revocaron** hace más de 30 días y los enlaces de un solo uso vencidos. Las invitaciones no se borran.
- Dependencias: `bullmq` 6.7.10 en la api (la misma de los workers) y `nodemailer` 10.6.1 en los workers, que trae sus tipos (la 10.6.2 tenía menos de un día).

---

## 8. Política de rutas y orden de los controles (T1.5, T1.8, T1.11)

`RoutePolicy` en `http/routes.ts` pasa a ser **[Propuesto]**:

```ts
type RoutePolicy =
  | { public: true; limit?: LimitName }
  | { session: 'any'; limit?: LimitName }        // /auth/me, /auth/logout: también con cajero activo
  | { session: 'account'; limit?: LimitName }    // acciones de la cuenta: 403 ACCOUNT_REQUIRED con cajero activo
  | { platform: true; limit?: LimitName }        // is_platform_admin; si no, 404 NOT_FOUND
  | {
      business: {
        action?: Action;          // sin acción: cualquier miembro activo
        store?: true;             // la ruta tiene :storeId
        module?: ModuleKey;
        account?: true;           // además exige la cuenta (no un cajero activo)
      };
      limit?: LimitName;
    };
```

`registerRoutes` sigue fallando cerrado: una ruta sin política no se registra.

Orden en cada solicitud:

1. `request_id` nuevo (también en la respuesta, `X-Request-Id`) y log con él.
2. `Origin` y tipo `application/json` (métodos que cambian algo). Lo que se rechaza aquí no cuenta para ningún límite.
3. Límite de solicitudes por IP (los de persona, sesión y negocio se aplican cuando ya se conocen).
4. Sesión: JWT válido y fila de `sessions` vigente → si no, 401 `UNAUTHENTICATED`.
5. Plataforma o negocio:
   - `:businessId` con forma de UUID (si no, 404); con cajero activo debe ser su negocio (si no, 404).
   - En `TenantDb.run(businessId)`: membresía activa de la identidad efectiva (si no, 404 `BUSINESS_NOT_FOUND`) y estado del negocio. Suspendido y método de escritura → 403 `BUSINESS_SUSPENDED`.
   - Con `:storeId`: local del negocio y dentro de los locales de la membresía (si no, 404 `STORE_NOT_FOUND`); con cajero activo, debe ser su local. Local inactivo y escritura → 409 `STORE_INACTIVE`, salvo en la ruta que lo edita.
   - Módulo apagado → 403 `MODULE_DISABLED` (`details.module`).
   - Rol: `can(roles, action)` → si no, 403 `FORBIDDEN_ROLE`.
6. Controlador. Recibe `{ requestId, userId, actorName, membershipId, roles, storeIds, businessId, storeId?, acting }`. Las escrituras que dependen del rol lo vuelven a comprobar dentro de su transacción.

Quien no es miembro recibe siempre 404 antes que cualquier 403: no se puede averiguar si un negocio existe.

### 8.1 Implementado en T1.8 y T1.11

Como las secciones 7.6, 8, 9.3 y 10. Precisiones y diferencias:

- **Requisito nuevo `allowInactiveStore`:** el tipo de la política no decía cómo exceptuar de `STORE_INACTIVE` a la ruta que edita el local. Solo la usa `PATCH /stores/:storeId`.
- **Registro de rutas:** además de la forma de la política, exige que coincida con la ruta. `business` solo bajo `/businesses/:businessId`; ninguna otra política ahí; `:storeId` si y solo si `store: true`; y la acción y el módulo deben existir (`isAction()` es nuevo en `@app/utils`).
- **Orden:** membresía, negocio suspendido, local, `account`, módulo y rol. Los controles del negocio van antes del límite por persona y de leer el cuerpo.
- **Escrituras:** `BusinessAccessService.write` bloquea la fila del negocio (`FOR NO KEY UPDATE`) y repite **todos** los controles, no solo el rol. Las escrituras de un negocio ocurren de a una.
- **Sin cambios:** guardar los mismos valores no sube la revisión ni registra nada (la revisión se comprueba igual). Una edición de local que además lo activa o desactiva queda como **una** entrada, `store.reactivated` o `store.deactivated`, con todos los campos cambiados.
- **Zona horaria:** solo nombres `Región/Ciudad` o `UTC`; se rechazan desfases y siglas. Se corrigen las mayúsculas y un alias válido se guarda como se escribió.
- **Módulo desconocido** en la ruta: 404 `NOT_FOUND`.
- **Cajero activo (D5-A):** la sesión trae el cajero (`SessionIdentity.acting`). Su alcance es solo el local del dispositivo, también si es dueño: `GET /stores` muestra ese local y la auditoría, solo sus entradas. Las rutas de nivel de negocio se consultan según su rol; desde el 2026-12-03 sus cambios exigen la cuenta (D5). Si deja de ser válido (membresía, cuenta, acceso o local), toda ruta del negocio responde 403 `CASHIER_SWITCH_REQUIRED`.
- **Auditoría:** `from` y `to` usan los días de `America/Santiago`; filtros o cursor inválidos dan 400 `VALIDATION_FAILED` (el contrato no tiene `INVALID_DATE`) y no se rechazan fechas futuras. El cursor conserva los microsegundos. Filtrar por un local ajeno a la persona da una página vacía.
- **Pendientes que quedaron para T1.10:** resueltos en la sección 8.2.

### 8.2 Implementado en T1.9 y T1.10

Como las secciones 7.4, 7.5, 9.3 y 10. Sin migraciones ni cambios en los contratos de `@app/types`.

**Resoluciones de la sesión principal** a lo que quedó abierto en T1.8:

1. `GET …/cashiers` y `POST …/cashier` siguen funcionando en el local del dispositivo aunque el cajero activo haya dejado de ser válido. Las demás rutas siguen respondiendo 403 `CASHIER_SWITCH_REQUIRED`; otros locales y negocios, 404. Si el local del dispositivo se desactiva, las dos responden 409 `STORE_INACTIVE` (también sin cajero activo) y la salida es cerrar sesión.
2. En un negocio suspendido el cambio de cajero **sí** se permite: solo cambia la sesión y los intentos del PIN. Fijar y restablecer un PIN siguen cerrados.
3. Con un cajero activo, cada solicitud de negocio comprueba que quien abrió la sesión siga siendo miembro activo del negocio; si no, 404 `BUSINESS_NOT_FOUND`.
4. `/auth/me` con cajero activo describe al cajero (reemplaza el 403 de la sección 6.6).
5. Los límites de PIN fallan cerrados si Valkey no responde.

**Precisiones y diferencias:**

- **Política `cashierSwitch`:** requisito nuevo, solo de esas dos rutas. En ellas, con un cajero activo, quien actúa es quien abrió la sesión, **sin roles** y atado al local del dispositivo. La sesión queda atada a ese local con una condición en el mismo `UPDATE`, así dos cambios simultáneos no la mueven (el que pierde responde 404 `STORE_NOT_FOUND`).
- **`/auth/me`:** `user` es quien abrió la sesión (así lo define el contrato), con `isPlatformAdmin: false`. `memberships` trae solo el negocio del dispositivo, con la membresía, los roles y el local del cajero. Si el cajero no sirve: `valid: false`, sin roles y `memberships: []`. Si quien abrió la sesión ya no es miembro, tampoco va el nombre del cajero (`''`).
- **Anular el cajero al desactivar:** no se vacían las columnas `acting_*` (la sesión volvería a los permisos de quien la abrió). Se marca `acting_since = 'epoch'`, en la misma transacción: ese cajero no vuelve a servir sin otro PIN, aunque se reactive la membresía. Su `since` sale como `1970-01-01T00:00:00.000Z`. Perder el acceso al local invalida al cajero solo mientras dure: si se le devuelve, vuelve a servir.
- **PIN y membresías:** desactivar no borra los PIN; al reactivar a la persona (o al aceptar una invitación nueva) siguen valiendo.
- **Administrador limitado a locales:** ve a quienes llegan a alguno de sus locales y a todos los dueños (de cada persona, solo los PIN de sus locales). **Solo cambia** a quien no sale de sus locales: a quien además llega a otros, o a todos, lo ve pero responde 403 `FORBIDDEN_ROLE`, porque sus roles valen también allá. A quien no ve, 404 `MEMBER_NOT_FOUND`; darle todos los locales, 403; un local ajeno, 404 `STORE_NOT_FOUND`. Las mismas reglas valen para un dueño limitado. El cajero dueño, limitado al local del dispositivo, solo consulta: cambiar el equipo exige la cuenta (D5, 2026-12-03).
- **Orden de los errores al cambiar un miembro:** `MEMBER_SELF_CHANGE` (aunque no cambie nada), `MEMBER_NOT_FOUND`, `FORBIDDEN_ROLE`, `MEMBER_CHANGED`. Guardar lo mismo no sube la revisión ni registra nada. Un cambio de estado que además cambia roles queda como **una** entrada, `member.deactivated` o `member.reactivated`.
- **`LAST_OWNER`:** cuenta dueños con membresía **y cuenta** activas, después del cambio y con el negocio bloqueado. Como nadie cambia su propia membresía y el acceso se vuelve a comprobar bajo el bloqueo, dos dueños que se quitan a la vez terminan con un 200 y un 403 o 404; `LAST_OWNER` queda para cuando quien pide deja de poder entrar (su cuenta se desactiva mientras tanto).
- **Restablecer un PIN:** un administrador no restablece el de un dueño (403). Sin PIN responde 204 sin registrar. Restablecer el propio se permite a quien tiene `members.manage`, con su cuenta.
- **Cambio de cajero:** el quinto fallo ya responde 423 `PIN_LOCKED`. Una membresía inactiva, sin acceso al local o con la cuenta desactivada responde 404 `MEMBER_NOT_FOUND`. Un cambio correcto queda en el log (ids), no en la auditoría. `member_pin.reset` y `member_pin.set` guardan `membershipId` y `storeId` en `after`. El argon2 del intento corre con el negocio bloqueado.
- **Regla del PIN:** `checkPin()` en `@app/utils`, también para la web. «Seguidos» incluye la vuelta (`7890`, `0987`).
- **Límites:** `pin` (5 por 15 min por persona) y `cashier` (20 por 15 min por sesión), además del general por IP. `GET …/cashiers` y el restablecimiento usan solo el general y siguen atendiendo sin Valkey: no prueban ningún PIN.

---

## 9. Contratos de la api

Todas bajo `/api`. Tipos en `@app/types`. Errores comunes a todas: `INVALID_JSON`, `VALIDATION_FAILED`, `UNSUPPORTED_MEDIA_TYPE`, `PAYLOAD_TOO_LARGE`, `ORIGIN_NOT_ALLOWED`, `TOO_MANY_REQUESTS`, `INTERNAL_ERROR`, `SERVICE_UNAVAILABLE`; con sesión, además `UNAUTHENTICATED`; en rutas de negocio, `BUSINESS_NOT_FOUND`, `BUSINESS_SUSPENDED` (escrituras), `FORBIDDEN_ROLE` y `CASHIER_SWITCH_REQUIRED`; en las que dicen `account`, `ACCOUNT_REQUIRED` con un cajero activo.

### 9.1 Acceso

| Método y ruta | Política | Entrada → salida | Errores propios |
| --- | --- | --- | --- |
| `POST /auth/login` | pública, `login` | `LoginRequest` → 200 `LoginResponse` + cookies | `INVALID_CREDENTIALS` |
| `POST /auth/refresh` | pública (cookie), `refresh` | — → 204 + cookies | `UNAUTHENTICATED` |
| `POST /auth/logout` | pública (cookie) | — → 204, borra cookies | — |
| `GET /auth/me` | `session: any` | → 200 `MeResponse` | — |
| `POST /auth/password` | `session: account` | `ChangePasswordRequest` → 204 + cookies | `CURRENT_PASSWORD_INVALID`, `WEAK_PASSWORD`, `ACCOUNT_REQUIRED` |
| `POST /auth/password-reset/request` | pública, `reset` | `PasswordResetRequest` → 202 | — |
| `POST /auth/password-reset/preview` | pública, `token` | `PasswordResetPreviewRequest` → 200 `PasswordResetPreviewResponse` | `RESET_LINK_INVALID` |
| `POST /auth/password-reset/confirm` | pública, `token` | `PasswordResetConfirmRequest` → 204 | `RESET_LINK_INVALID`, `WEAK_PASSWORD` |
| `POST /auth/invitations/preview` | pública, `token` | `InvitationPreviewRequest` → 200 `InvitationPreviewResponse` | `INVITATION_NOT_FOUND`, `INVITATION_UNAVAILABLE` |
| `POST /auth/invitations/accept` | pública, `token` | `AcceptInvitationRequest` → 200 `AcceptInvitationResponse` + cookies | `INVITATION_NOT_FOUND`, `INVITATION_UNAVAILABLE`, `INVALID_CREDENTIALS`, `WEAK_PASSWORD`, `ALREADY_MEMBER`, `BUSINESS_SUSPENDED` |

### 9.2 Plataforma (`platform: true`)

| Método y ruta | Entrada → salida | Errores propios |
| --- | --- | --- |
| `GET /platform/businesses` | `PlatformBusinessQuery` → 200 `Page<PlatformBusinessDto>` | — |
| `POST /platform/businesses` | `CreateBusinessRequest` → 201 `CreateBusinessResponse` | `INVALID_RUT` |
| `GET /platform/businesses/:businessId` | → 200 `PlatformBusinessDto` | `BUSINESS_NOT_FOUND` |
| `POST /platform/businesses/:businessId/suspend` | `ChangeBusinessStatusRequest` → 200 `PlatformBusinessDto` | `BUSINESS_NOT_FOUND`, `INVALID_TRANSITION`, `REASON_REQUIRED` |
| `POST /platform/businesses/:businessId/reactivate` | `ChangeBusinessStatusRequest` → 200 `PlatformBusinessDto` | `BUSINESS_NOT_FOUND`, `INVALID_TRANSITION` |
| `POST /platform/businesses/:businessId/owner-invitations` | `InviteOwnerRequest` → 201 `InviteOwnerResponse` | `BUSINESS_NOT_FOUND`, `ALREADY_MEMBER` |

### 9.3 Negocio (`business: …`; prefijo `/businesses/:businessId`)

| Método y ruta | Acción / opciones | Entrada → salida | Errores propios |
| --- | --- | --- | --- |
| `GET` (sin sufijo) | cualquier miembro | → 200 `BusinessDto` | — |
| `PATCH` (sin sufijo) | `settings.manage`, `account` | `UpdateBusinessRequest` → 200 `BusinessDto` | `BUSINESS_CHANGED`, `INVALID_RUT` |
| `PUT /modules/:module` | `settings.manage`, `account` | `SetModuleRequest` → 200 `BusinessModuleDto` | — |
| `GET /stores` | cualquier miembro | → 200 `StoreDto[]` (solo los de sus locales; el dueño ve también los inactivos) | — |
| `POST /stores` | `settings.manage`, `account` | `CreateStoreRequest` → 201 `StoreDto` | `STORE_NAME_TAKEN`, `INVALID_TIMEZONE` |
| `PATCH /stores/:storeId` | `settings.manage`, `store`, `account` | `UpdateStoreRequest` → 200 `StoreDto` | `STORE_CHANGED`, `STORE_NAME_TAKEN`, `INVALID_TIMEZONE`, `LAST_STORE` |
| `GET /members` | `members.manage` | → 200 `MemberDto[]` | — |
| `PATCH /members/:membershipId` | `members.manage`, `account` | `UpdateMemberRequest` → 200 `MemberDto` | `MEMBER_NOT_FOUND`, `MEMBER_CHANGED`, `MEMBER_SELF_CHANGE`, `LAST_OWNER` |
| `GET /invitations` | `members.manage` | → 200 `InvitationDto[]` (abiertas) | — |
| `POST /invitations` | `members.manage`, `account` | `CreateInvitationRequest` → 201 `InvitationSentResponse` | `ALREADY_MEMBER`, `INVITATION_PENDING`, `STORE_NOT_FOUND` |
| `POST /invitations/:invitationId/resend` | `members.manage`, `account` | — → 200 `InvitationSentResponse` | `INVITATION_NOT_FOUND`, `INVITATION_UNAVAILABLE` |
| `POST /invitations/:invitationId/revoke` | `members.manage`, `account` | — → 204 | `INVITATION_NOT_FOUND`, `INVITATION_UNAVAILABLE` |
| `PUT /stores/:storeId/pin` | cualquier miembro, `store`, `account` | `SetPinRequest` → 204 | `CURRENT_PASSWORD_INVALID`, `WEAK_PIN`, `ACCOUNT_REQUIRED` |
| `DELETE /stores/:storeId/members/:membershipId/pin` | `members.manage`, `store`, `account` | — → 204 | `MEMBER_NOT_FOUND` |
| `GET /stores/:storeId/cashiers` | cualquier miembro, `store` | → 200 `CashierCandidate[]` | — |
| `POST /stores/:storeId/cashier` | cualquier miembro, `store` | `SwitchCashierRequest` → 200 `SwitchCashierResponse` | `MEMBER_NOT_FOUND`, `PIN_NOT_SET`, `INVALID_PIN`, `PIN_LOCKED` |
| `GET /audit` | `audit.view` | `AuditQuery` → 200 `Page<AuditEntryDto>` | — |

Un administrador solo gestiona invitaciones y PIN de sus locales. Los códigos y su estado HTTP están en `API_ERROR_STATUS`; los `details` tipados, en `errors.ts`. Los errores de validación de DTO se responden como `VALIDATION_FAILED` con `details.fields` en español.

---

## 10. Auditoría (T1.4)

`AuditService.record(tx, entry)` escribe en la **misma transacción** que el cambio **[Decidido]**, sin `RETURNING`, y filtra `before` y `after` con `AUDIT_ALLOWED_FIELDS` (campos fuera de la lista se descartan; una prueba lo comprueba). Solo guarda los campos que cambiaron.

| Acción | Entidad | Quién | `before` / `after` |
| --- | --- | --- | --- |
| `business.created` | `business` | Plataforma | after: name, rut, status |
| `business.updated` | `business` | Dueño | name, rut |
| `business.suspended`, `business.reactivated` | `business` | Plataforma | status; `reason` |
| `store.created` | `store` | Dueño | after: name, address, timezone, active |
| `store.updated`, `store.deactivated`, `store.reactivated` | `store` | Dueño | campos cambiados |
| `module.enabled`, `module.disabled` | `business_module` (sin `entity_id`) | Dueño | module, enabled |
| `invitation.created` | `invitation` | Dueño, administrador o plataforma | after: roles, storeIds, expiresAt |
| `invitation.resent` | `invitation` | ídem | expiresAt, sentCount |
| `invitation.revoked` | `invitation` | ídem | status |
| `member.joined` | `membership` | La persona invitada | after: userId, roles, storeIds, active, invitationId |
| `member.updated` | `membership` | Dueño o administrador | roles, storeIds |
| `member.deactivated`, `member.reactivated` | `membership` | ídem | active |
| `member_pin.set` | `member_pin` (`entity_id` = membresía, `store_id` = local) | La persona | after: membershipId, storeId |
| `member_pin.reset` | `member_pin` | Dueño o administrador | membershipId, storeId |
| `member_pin.locked` | `member_pin` | Quien abrió la sesión | after: locked |
| `platform.admin_granted` | `user` (sin negocio) | Plataforma | after: isPlatformAdmin |

Nunca: claves, PIN, tokens ni sus hashes, correos, datos de clientes. Se copian `actor_name` (y `authorized_by_name`, que en la fase 1 siempre es nulo) para que la historia sobreviva a cambios posteriores. Ingresos, cierres de sesión y cambios de clave no van a la auditoría del negocio (no son del negocio); se registran en el log con el id de la persona.

Lectura: el dueño ve todo el negocio, incluidas las acciones de la plataforma sobre él; un administrador, solo las entradas con `store_id` de sus locales **[Decidido]**. Paginación por `(at, id)` descendente.

---

**Implementado en T1.4:** `modules/audit/`. Los campos «cambiados» se calculan solo cuando llegan `before` y `after`; las acciones que identifican algo sin `entity_id` (`module.*`) pasan solo `after`. Un valor permitido debe ser texto, número, booleano, nulo, fecha o lista de textos.

---

## 11. Correos por la cola (T1.7)

- Cola `email`, trabajos `invitation`, `password-reset` y `account-setup` (`email-jobs.ts`). Los encola la api **después** del `COMMIT`. Si encolar falla, el cambio queda guardado y la respuesta dice `delivery: 'not_queued'`; la pantalla ofrece reenviar.
- Los payloads llevan los datos ya resueltos (destino, nombre del negocio, quién invita, roles, enlace y vencimiento) **[Decidido]**: la base solo guarda hashes, así que el enlace no se puede reconstruir después. Consecuencia: el enlace vigente queda en Valkey mientras el trabajo existe (completados: 1 hora; fallidos: se conservan, y el enlace vence a las 24 h). Nunca se registran en logs.
- `jobId` determinista: `email-invitation-<invitationId>-<sentCount>`, `email-<purpose>-<oneTimeTokenId>`. Reintentos: 5, exponencial desde 10 s.
- Repetir un trabajo es seguro: a lo más llega el mismo correo dos veces, con el mismo enlace (SMTP no permite garantizar un único envío).
- Workers: `nodemailer`, plantillas HTML con versión de texto en `apps/workers/src/email/templates/`, en español, con escape de todo dato. Variables nuevas: `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` (también en `compose.yaml`). Los workers no necesitan PostgreSQL en esta fase.
- **Decidido en T1.13** (cierra lo pendiente desde T0.7): la prueba de punta a punta lee los correos en la API de Mailpit. `compose.local.yaml` publica solo ese puerto y solo en `127.0.0.1:8025`; el SMTP no se publica, y `compose.yaml` y `compose.prod.yaml` no nombran a Mailpit (lo comprueba `apps/api/test/compose-mailpit.spec.ts`). `pnpm smoke` admite en `localhost` ese puerto y ningún otro además de los de Caddy; contra otro destino sigue fallando si hay un Mailpit.

---

## 12. Pantallas (T1.12)

Con un cajero activo (D5), `/equipo` y `/ajustes` se pueden consultar y avisan que cambiar algo exige ingresar con la cuenta: «Invitar persona», los datos del negocio, los locales y los módulos quedan deshabilitados, y no se ofrecen editar, desactivar, reenviar, revocar ni restablecer un PIN.

| Pantalla | Qué se conecta |
| --- | --- |
| `lib/api.ts`, `AuthProvider`, `lib/safe-next.ts` | Cliente con `ApiError` tipado, renovación con un solo vuelo entre pestañas (Web Locks), `/api/auth/me`, redirección a `/ingresar?next=…` |
| Marco de la app | Selector de negocio y local (ids en `localStorage`, nunca tokens); se elimina la barra de rol simulado en las pantallas conectadas |
| `/ingresar` | Ingreso real; enlace «¿Olvidaste tu clave?» |
| `/invitacion` | Lee `#token`, vista previa, cuenta nueva (nombre + clave) o existente (su clave) |
| `/recuperar` (**nueva**) | Pedir el enlace y fijar la clave nueva (también la activación del operador) |
| `/plataforma` | Lista, alta, suspender, reactivar y reinvitar al dueño |
| `/equipo` | Miembros, invitaciones abiertas (reenviar, revocar), cambiar roles y locales, desactivar, restablecer PIN |
| `/ajustes` | Datos del negocio, locales, módulos y la bienvenida del primer ingreso (D7) |
| `/cuenta` (**nueva**, **[Propuesto]**) | Cambiar la clave y fijar el PIN propio en cada local: lo necesita toda persona, no solo quien tiene `settings.manage` |
| `/auditoria` | Registro con filtros y paginación; etiquetas en español por acción |

`MIN_PASSWORD_LENGTH` de `lib/validation.ts` pasa a usar `PASSWORD_MIN_LENGTH` de `@app/types`. La pantalla de cambio de cajero llega con `/caja` en la fase 4 (la api queda lista en T1.10). Política CSP **[Sin verificar; T1.12]**: `default-src 'self'; script-src 'self'` con *nonce* si TanStack Start inserta scripts en línea; `img-src 'self' data: https://media.<dominio>`; `connect-src 'self'`; `frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'`.

---

## 13. Plan por tareas

Sigue las olas de `phase-1.md`; las tareas de una misma ola van en paralelo.

| Tarea | Archivos principales | Listo cuando (además de lo de `phase-1.md`) | Verificación |
| --- | --- | --- | --- |
| T1.2 | `01-roles.sh`, `verify-database.sql`, migración 0001, `infra/database/tenant-db.ts`, `migrator.ts`, `env.validation.ts` | Las comprobaciones de 2.6 y la del migrador fallan con una tabla sin `FORCE` | `pnpm test:int`, `pnpm smoke` |
| T1.3 | Migraciones 0002–0010 | Políticas y permisos de la sección 3 probados como `erp_app` y `erp_platform` | `pnpm test:int` |
| T1.4 | 0011, `modules/audit/` | Campos fuera de la lista no se guardan | `pnpm test`, `pnpm test:int` |
| T1.5 | `modules/auth/`, `http/` (política, origen, límites) | Pruebas de ingreso, rotación, reuso, cierre, origen y límites | `pnpm test:int` (api) |
| T1.6 | `modules/platform/`, scripts `platform:create`, `business:create` | `erp_platform` no lee `stores` | `pnpm test:int` |
| T1.7 | Invitaciones y recuperación en la api; `apps/workers/src/email/` | Trabajo repetido sin efectos extra | `pnpm test:int` (api y workers) |
| T1.8 | `modules/businesses/`, `modules/stores/` | Aislamiento con un local de otro negocio | `pnpm test:int` |
| T1.9 | `modules/members/` | Dos cambios simultáneos no dejan el negocio sin dueño | `pnpm test:int` |
| T1.10 | PIN y cambio de cajero | Bloqueo al quinto intento, también con intentos simultáneos | `pnpm test:int` |
| T1.11 | Módulos | `MODULE_DISABLED` con `details.module` | `pnpm test:int` |
| T1.12 | `apps/web` | Ninguna de las pantallas conectadas usa `lib/demo` | `pnpm --filter @app/web test`, prueba manual |
| T1.13 | Playwright y pruebas de aislamiento | Operador → dueño → cajero | `pnpm test:web` |
| T1.14 | `smoke.sh`, `compose.yaml` (red `backend` interna y red de salida para los workers; superusuario solo por socket local) | Humo: 401 sin sesión, 403 con otro origen | `pnpm smoke` |

Dependencias nuevas que hay que aprobar en su tarea (ninguna se agrega en T1.0): `argon2` (nativa: `allowBuilds` y probarla en Alpine), `jose` (JWT), `class-validator` y `class-transformer` (DTO, ya exigidos por `CLAUDE.md`) y un lector de cookies (`cookie`) en la api; `nodemailer` en los workers. Los límites de solicitudes se hacen con Valkey sin librería.

---

## 14. Riesgos

| Riesgo | Mitigación |
| --- | --- |
| Una clave foránea revela si un id existe en otro negocio (su error lo dice) **[Verificado]** | Los ids son UUIDv7 con 74 bits aleatorios; la api valida en el negocio antes de escribir y no devuelve el detalle del error de la base |
| `users` es global y `erp_app` puede leer todas las cuentas | Permisos por columna; las consultas de miembros siempre parten de `memberships` del negocio. Aceptado |
| Un PIN de 4 dígitos se descifra fácil si se filtra la base | El bloqueo en línea es la protección real; los PIN no protegen nada fuera de la caja |
| Enlaces vigentes en Valkey | Valkey sin puertos publicados y con clave; enlaces de 24 h; completados borrados a la hora |
| Cookie `Secure` en `http://localhost` con Safari | Probar en T1.5; si falla, desarrollar con Chrome o Firefox o con el stack local en HTTPS |
| Cambiar de cajero deja la sesión con permisos de cajero: la dueña necesita PIN para volver, y para gestionar el negocio, su cuenta | Es lo buscado (D5): con PIN la dueña consulta; para cambiar el equipo o los ajustes cierra sesión y entra con su clave |
| El operador ve el correo y el nombre del dueño | Necesario para dar soporte; no ve nada más |

---

## 15. Qué se verificó y qué no

**Verificado** en un contenedor desechable `postgres:18.7-alpine` (`erp-t10-probe`), con los roles creados por el `01-roles.sh` real del repositorio, conectando como cada rol; el contenedor y su volumen se eliminaron al terminar:

- Con los privilegios por defecto actuales, una función nueva de `erp_owner` es ejecutable por `erp_app` y una tabla nueva le da `SELECT` y `UPDATE` (no `TRUNCATE`). Tras las tres `ALTER DEFAULT PRIVILEGES … REVOKE` ejecutadas **como `erp_owner`**, ni la función ni la tabla nuevas le dan nada, y `pg_default_acl` queda solo con la revocación de `EXECUTE` a `PUBLIC`.
- Sin contexto, 0 filas en todas las tablas de negocio; con el negocio A, solo las de A; insertar o mover filas a B falla por la política; `UPDATE` sobre B afecta 0 filas; `TRUNCATE` y `DELETE` sin permiso fallan.
- Tras un `set_config(…, true)` y `COMMIT`, en la misma conexión la variable vale `''` (no `NULL`); con `nullif` la consulta devuelve 0 filas y `''::uuid` da error.
- Lectura por persona (`app.user_id`): sus membresías de A y B y esos dos negocios; con negocio y persona fijados a la vez, solo las membresías del negocio.
- Un trigger cuya función `erp_app` no puede ejecutar se dispara igual en el `UPDATE` de `erp_app`.
- `erp_app` crea cuentas sin `is_platform_admin` y no puede fijarlo ni cambiarlo (permisos por columna).
- Las claves foráneas desde `sessions` hacia `memberships` (RLS forzada) se comprueban sin contexto y aceptan o rechazan según exista la fila.
- `audit_log`: `erp_platform` inserta sin `RETURNING`; con `RETURNING` falla; no puede leer. `erp_app` inserta y lee en su negocio; `UPDATE` y `DELETE` fallan por permisos; el dueño, aun quitando `FORCE`, choca con el trigger, y también al hacer `TRUNCATE`.
- `erp_platform` solo ve membresías e invitaciones de dueño, no puede crear invitaciones de otro rol y no puede leer `stores`.
- `erp_owner` ve 0 filas y no puede insertar con `FORCE`; dentro de una transacción, `NO FORCE` → relleno → `FORCE` funciona y `FORCE` queda restaurado; `erp_app` no puede quitar `FORCE`.
- D1-A: sin `GRANT EXECUTE`, `erp_app` no puede llamar la función; con `erp_owner` de dueño devuelve 0 filas; `ALTER FUNCTION … OWNER TO erp_lookup` exige `CREATE` en el esquema (se concede y revoca en la misma transacción); `erp_lookup` necesita además `USAGE` en `public`; así la función encuentra la invitación y `erp_lookup` no puede leer otras columnas.
- D1-B: la búsqueda por hash dentro del negocio correcto encuentra la invitación; con otro negocio, 0 filas.
- `uuidv7()` existe en PostgreSQL 18.7.
- `pnpm typecheck` y `pnpm lint` del repositorio pasan con los tipos nuevos (y con el estado de `packages/utils/` de T1.1 en ese momento), igual que `prettier --check` sobre `packages/types/src`; los tipos compilados se cargan con `require()` desde CommonJS.

**Sin verificar** (cada tarea lo comprueba):

- ~~`SELECT … FOR NO KEY UPDATE` sobre `businesses` por `erp_app` con permiso de `UPDATE` solo por columnas (T1.9).~~ **Verificado en T1.3:** en el contexto del negocio bloquea la fila (otra transacción con `NOWAIT` falla); con otro negocio o sin contexto no devuelve filas.
- Cookies `Secure` en `http://localhost` con Safari. T1.5 no tenía Safari; tampoco se probaron en un navegador Chrome o Firefox (las pruebas usan un cliente HTTP).
- ~~Que el proxy de Nitro conserve `Origin` y agregue `X-Forwarded-For` (T1.5).~~ **Verificado en T1.5**, con la salvedad de la sección 6.6.
- ~~`argon2` en la imagen Alpine (T1.5).~~ **Verificado en T1.5** en `linux/amd64`: la imagen de la api carga el binario musl sin compilador, con Node 24.22.3; una verificación con 19 MiB tomó cerca de 58 ms (mediana) en el equipo de desarrollo. El paquete trae el binario musl para arm64, pero no se ejecutó. **Sin medir** el tiempo en el VPS.
- CSP con TanStack Start (*nonce* en scripts en línea) (T1.12).
- Salvo lo anotado como implementado (T1.2 a T1.8 y T1.11), las secciones 5 a 12 son diseño, no código.
