# Diseño de la fase 2: catálogo

**Tarea:** T2.0. **Estado:** **propuesta, pendiente de aprobación.** Ninguna decisión de la sección 0 está aprobada. **Fecha:** 2026-12-01. **Revisado por:** dba (SQL probado en PostgreSQL 18.7 desechable), seguridad y ux.

Fuentes: `CLAUDE.md` (Catalog, Domain rules, Tenancy, RLS, Roles, Audit log, File storage), `docs/PRODUCT.md` («Fases 2 y 3»), `docs/tasks/README.md`, `docs/tasks/phase-2.md`, `docs/design/phase-1.md` y el código de la fase 1: `apps/api/src` (`http/routes.ts`, `http/csrf.ts`, `http/rate-limit.ts`, `modules/businesses/business-access.service.ts`, `modules/stores/*`, `modules/audit/*`), las migraciones 0001 a 0011, `infra/scripts/sql/verify-database.sql`, `apps/api/test/support/*`, `packages/types/src/*`, `packages/utils/src/*`, `compose.yaml`, `infra/caddy/Caddyfile`, `infra/garage/garage.toml`, `infra/scripts/garage-init.sh`, `apps/web/app/lib/{api,csp,navigation}.ts`, `apps/web/app/components/layout/app-shell.tsx` y `apps/web/app/routes/_app/ajustes.tsx`.

A diferencia de T1.0, este diseño **no escribe** los contratos en `packages/types`: van aquí y los crea T2.1 (sección 7).

Marcas:

- **[Decidido]**: ya está en `CLAUDE.md`, `PRODUCT.md`, `phase-2.md` o en el diseño aprobado de la fase 1.
- **[Propuesto]**: lo propone este diseño; se aprueba junto con el documento.
- **[Por aprobar Dn]**: depende de una decisión de la sección 0.
- **[Verificado dba]**: probado por dba en un PostgreSQL 18.7 desechable, con los roles reales y las migraciones 0001–0015 corregidas (118 de 118 resultados esperados, con transcripción). dba **no** probó Jest ni el campo `error.constraint` que entrega `pg`.
- **[Verificado]**: comprobado contra el código, el registro de npm, la documentación citada o un contenedor (sección 16).
- **[Sin verificar]**: la tarea indicada debe comprobarlo.
- **[No existe]**: pieza que el diseño usa y que todavía no está en el código.

---

## 0. Decisiones que debes aprobar

Ninguna está aprobada. Las del grupo A cambian qué hace el producto y **necesitan tu criterio**; las del grupo B son técnicas y se pueden aprobar en bloque si no ves nada raro. La explicación larga de las que la necesitan está en 0.3.

### 0.1 Grupo A: necesitan tu criterio

| #   | Pregunta                                                                        | Recomiendo                                                                                                                                                                            | Alternativa                                     | Qué pasa después                                                                                                                                                                                       |
| --- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| D1  | ¿El catálogo cobra ILA y el impuesto a bebidas azucaradas? (decisión abierta 3) | No por ahora: solo IVA 19 % o exento                                                                                                                                                  | Columna `additional_tax` ahora                  | Una botillería no tiene ILA correcto hasta decidirlo; decidir antes de vender a botillerías (T4.0). Agregarlo luego es una columna                                                                     |
| D2  | ¿Marcamos ya los productos de venta restringida (alcohol)? (decisión abierta 4) | No crear la columna; decidirlo en T4.0                                                                                                                                                | `restricted_sale` ahora, sin uso                | Agregar un booleano después es trivial                                                                                                                                                                 |
| D3  | ¿Quién crea y edita categorías, productos y servicios?                          | Dueño y administrador **con todos los locales**. Un administrador (o dueño) limitado solo cambia los precios de **sus** locales                                                       | Todo administrador edita todo el catálogo       | El limitado no puede crear productos                                                                                                                                                                   |
| D4  | ¿Se puede cambiar el catálogo desde la caja, con un PIN? (seguridad R10)        | **No**: toda escritura del catálogo, incluidos precios por local y fotos, exige la cuenta (`account: true`, 403 `ACCOUNT_REQUIRED` con un cajero activo). Leer y buscar por código sí | Se permite según los roles del cajero activo    | Nadie cambia precios desde la caja con un PIN; quien quiera hacerlo ingresa con su clave. Ver 0.3                                                                                                      |
| D5  | ¿La bodega edita productos? ¿Quién ve el costo?                                 | Todos ven el catálogo; el **costo** solo dueño, administrador y bodega; la bodega no edita en esta fase                                                                               | La bodega edita productos y códigos, no precios | Si molesta en la fase 5, se agrega una acción sin tocar tablas                                                                                                                                         |
| D6  | ¿Se escribe el costo a mano mientras no hay compras?                            | Sí: opcional, **neto**, por unidad de venta; desde la fase 5 lo recalculan las compras                                                                                                | Solo lectura hasta la primera compra            | Sin esto, un negocio sin compras nunca tiene margen en reportes                                                                                                                                        |
| D7  | El nombre de un servicio, ¿único por categoría o en todo el negocio?            | Igual que los productos: único **por categoría y por tipo**; los sin categoría forman su propio grupo; un producto y un servicio pueden llamarse igual                                | Servicios únicos en todo el negocio             | Una sola restricción en la base                                                                                                                                                                        |
| D8  | Balanza: ¿el código trae peso o precio, con qué formato?                        | **Fuera de esta fase** hasta tener una etiqueta real y el modelo de balanza                                                                                                           | —                                               | `parseScaleBarcode()` sale de T2.1. Los EAN-13 que empiezan con `2` se aceptan como códigos normales; al configurar la balanza habrá que listarlos. Decidir antes de T4.4 si el cliente vende a granel |
| D9  | ¿Carga inicial desde Excel o CSV?                                               | No en esta fase; evaluarlo con el primer cliente                                                                                                                                      | Importar CSV ahora                              | Cargar cientos de productos a mano toma tiempo                                                                                                                                                         |
| D10 | Orden alfabético con ñ                                                          | Aceptar por ahora que la ñ quede **al final** («zapallo» antes que «ñoqui»)                                                                                                           | Ordenar con la intercalación `es-CL-x-icu`      | Con la alternativa hay que probarla en índice y cursor, y reindexar cuando cambie ICU. Ver 0.3                                                                                                         |
| D11 | ¿Se puede usar el catálogo antes de crear el primer local?                      | La api lo permite (el catálogo es del negocio), pero la web **mantiene** la regla de la fase 1: sin locales, el dueño va primero a `/ajustes`                                         | Mostrar el catálogo también sin locales         | Un paso más en el primer ingreso; ningún cambio en la api                                                                                                                                              |

### 0.2 Grupo B: técnicas

| #   | Tema                                                 | Recomiendo                                                                                                                                                                                                     | Alternativa                                     | Qué pasa después                                                                                    |
| --- | ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| D12 | Categorías                                           | Un nivel, opcionales, compartidas por productos y servicios, ordenadas por nombre                                                                                                                              | Árbol (`parent_id`) u obligatorias              | Pasar a dos niveles después es una columna                                                          |
| D13 | Baja                                                 | Ítems y categorías **solo se desactivan**; un inactivo **conserva su nombre**. Una categoría inactiva no recibe ítems nuevos; los que tiene **siguen en ella** y la web la muestra «(inactiva)»                | Liberar el nombre al desactivar                 | Para reutilizar un nombre hay que reactivar o renombrar                                             |
| D14 | Códigos de barras                                    | Solo EAN-8, UPC-A y EAN-13 con dígito verificador; un UPC-A se guarda como EAN-13 (`0` adelante) **antes** de la restricción única; UPC-E y códigos internos no (los internos van en `sku`, único por negocio) | Cualquier código alfanumérico                   | Con la alternativa, un error del lector se guarda como válido                                       |
| D15 | Tipo y unidad                                        | El **tipo** (producto o servicio) no cambia nunca. La **unidad** (unidad, kg, l) se puede cambiar hasta el primer movimiento de stock (lo bloquea T3.1)                                                        | Unidad fija desde el alta                       | Cambiar la unidad con historia cambiaría su sentido                                                 |
| D16 | Lectura de códigos                                   | Lector (USB o Bluetooth, actúa como teclado) y escritura a mano. **Sin cámara** en esta fase                                                                                                                   | Leer con la cámara                              | La cámara exige una librería nueva (`BarcodeDetector` no está en Safari ni Firefox)                 |
| D17 | Fotos por ítem                                       | **Una**                                                                                                                                                                                                        | Varias (galería)                                | Varias exige una tabla nueva                                                                        |
| D18 | Cómo llega la foto                                   | **Cuerpo binario** `image/jpeg`, `image/png` o `image/webp`, procesado en la misma solicitud de la api. Cambia la regla «solo JSON» de la sección 6.4 de la fase 1, solo para esa ruta                         | `multipart/form-data` o procesar en los workers | Ver 0.3                                                                                             |
| D19 | Fotos reemplazadas, quitadas y de ítems desactivados | Las reemplazadas o quitadas **se borran** del bucket tras confirmar el cambio. Un ítem desactivado **conserva** su foto (al reactivarlo vuelve igual)                                                          | Conservar todas, o borrar al desactivar         | Sin historial de fotos; Garage no tiene respaldo, así que conservarlas no permitiría recuperar nada |
| D20 | Vista previa de la foto antes de subirla             | Agregar `blob:` a `img-src` de la CSP                                                                                                                                                                          | Sin vista previa, o leerla como `data:`         | Una imagen `blob:` no ejecuta código; el cambio es en `csp.ts`                                      |
| D21 | Logo del negocio                                     | **No** en T2.5; hacerlo con los comprobantes (T4.9), con la misma tubería                                                                                                                                      | En T2.5, con `businesses.logo_key`              | Ninguna para el catálogo                                                                            |
| D22 | ¿Qué se audita?                                      | **Todo** cambio de categorías, ítems, códigos, fotos y precios por local; los de precio con acción propia                                                                                                      | Solo precio, impuesto y costo                   | `CLAUDE.md` exige precios; lo demás es poco volumen                                                 |

### 0.3 Explicaciones

**D4 (escribir solo con la cuenta).** Con la regla D5 aprobada en la fase 1, quien entra con su PIN en la caja queda limitado al local del dispositivo, también si es dueño (`resolveCashier` devuelve `storeIds: [storeId]`) **[Verificado]**. Sin D4, un administrador con PIN podría cambiar precios del local desde la caja, y quien conozca su PIN también. D4 no cambia la regla D5: agrega `account: true` a las rutas nuevas que escriben. Es el mismo criterio que seguridad pide para las rutas de gestión de la fase 1 (sección «Antes de la fase 2»). Si más adelante la caja necesita crear un producto al vuelo, se decide en T4.0.

**D10 (ñ).** El orden por `name_key` usa la intercalación por defecto de la base: dba comprobó que «zapallo» queda antes que «ñoqui». `ORDER BY name_key COLLATE "es-CL-x-icu"` los ordena bien en una expresión **[Verificado dba]**, pero no se probó como intercalación de columna o de índice, ni con el cursor de la paginación (que debe comparar con la misma intercalación). Además, un índice con intercalación ICU debe reconstruirse cuando cambia la versión de ICU de PostgreSQL. Por eso recomiendo aceptarlo por ahora; si te importa, T2.3 lo implementa y lo prueba.

**D18 (foto binaria).** El diseño aprobado de la fase 1 (sección 6.4) exige cuerpos JSON como defensa contra CSRF, y `assertJsonContent` lo aplica a toda ruta que escribe **[Verificado]**. Los tipos `image/*` no son «simples» para CORS: otro sitio no puede enviarlos sin un preflight, así que se conserva la misma protección, además del control de `Origin`. `multipart/form-data` sí es «simple» (un formulario de otro sitio puede enviarlo) y exigiría otra dependencia. Procesar en los workers obligaría a guardar el original, un estado «procesando» y una limpieza, sin beneficio con fotos de 8 MB. Consecuencia: la sección 6.4 de la fase 1 pasa a decir «JSON, salvo las rutas declaradas como imagen».

### 0.4 Contradicciones y vacíos encontrados

1. **`name_key` y la versión de Node.** T1.1 y `phase-2.md` dicen «al cambiar la versión **mayor** de Node». Lo que importa es la versión de **Unicode/ICU**, y Node la cambia también en versiones menores: `node:24.22.3-alpine` trae Unicode 17.0 e ICU 78.3, y el Node 25.9.0 de este equipo, Unicode 17.0 e ICU 78.2 **[Verificado]**. Propuesta en 6.1.
2. **Márgenes de un servicio.** `CLAUDE.md` dice `bufferMinutes` (un nombre, «before/after»); se usan dos columnas.
3. **Precio a granel.** `CLAUDE.md` guarda cantidades en gramos y mililitros pero no dice si el precio es por gramo o por kilo. Se propone: precio y costo **por unidad de venta** (1 unidad, 1 kg o 1 l); `min_stock` en la unidad base.
4. **`sku`.** No dice si es único. Se propone único por negocio (409 `SKU_TAKEN`), en mayúsculas.
5. **`parseScaleBarcode()`** está en T2.1 pero depende de D8.
6. **Escrituras en fila.** `BusinessAccessService.write` bloquea la fila del negocio en **toda** escritura **[Verificado]**. Sirve para el catálogo (9.6), pero en la fase 4 pondría en fila todas las ventas del negocio: lo debe revisar T4.0.
7. **Variables de Garage.** `CLAUDE.md` da a la api `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` y `S3_BUCKET`. Seguridad pide (R6) una llave propia de la api **solo para el bucket público**: cambia esa lista (10.1).
8. **Origen de las fotos.** `.env.example` define `MEDIA_PUBLIC_URL=http://erp-media.web.garage.localhost:3902` y la CSP de la web deriva otro origen (`media.<host de VITE_APP_URL>`) **[Verificado]**. Hoy no choca porque la CSP solo se envía en producción, pero nada garantiza que coincidan (R14, 10.4).
9. **La web compara la ruta exacta.** `app-shell.tsx` busca la sección con `item.to === pathname` **[Verificado]**: en `/catalogo/$itemId` no encontraría la sección y no aplicaría sus guardas de permiso y módulo (12).

---

## Antes de la fase 2 (hallazgos de la fase 1; ramas `fix/`, requieren aprobación)

Seguridad recomienda resolverlos antes de empezar el catálogo. Cada uno es una rama `fix/` aparte, con su prueba; la última columna dice qué hay que aprobar o si ya se aprobó.

| Rama propuesta                    | Qué cambia                                                                      | Por qué ahora                                                                                                                      | Requiere aprobar                                                                                                   |
| --------------------------------- | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `fix/account-required-management` | `account: true` en invitar, cambiar miembros, editar negocio, locales y módulos | Hoy, quien conozca el PIN de un dueño puede crearse una cuenta de dueño con clave propia. El catálogo (D4) seguiría la misma regla | **Sí**: cambia el efecto de la regla D5 aprobada en la fase 1 (con PIN ya no se gestiona el equipo ni los ajustes) |
| `fix/host-prefix-cookie`          | Cookie de acceso con prefijo `__Host-` (renombra `erp_at`)                      | Impide que un subdominio (por ejemplo, `media.`) fije la cookie                                                                    | Sí: cierra todas las sesiones al desplegar                                                                         |
| `fix/origin-before-rate-limit`    | Comprobar `Origin` y el tipo de contenido **antes** de sumar al contador por IP | Otro sitio abierto en un local puede agotar el límite de ingreso de esa IP                                                         | **Aprobado (2026-12-03) y hecho:** cambia el orden de la sección 6.6 de la fase 1                                  |
| `chore/dependency-audit-ci`       | `pnpm audit --prod` en CI                                                       | La fase 2 agrega `sharp` y `@aws-sdk/client-s3`, que procesan datos externos                                                       | Sí (puede romper CI por avisos de terceros)                                                                        |

---

## 1. Alcance

Entra: categorías; productos y servicios (crear, editar, desactivar, listar con búsqueda, filtros y paginación); códigos de barras; precios propios por local; búsqueda por código para la caja; una foto por ítem en el bucket público; reglas compartidas en `@app/utils`; pantallas del catálogo.

No entra: stock y movimientos (fase 3), venta y uso del código en la caja (fase 4), costo promedio por compras (fase 5), recursos que hacen cada servicio (fase 6), recetas de insumos (fase 8), promociones, balanza (D8), impuestos adicionales (D1), venta restringida (D2), carga masiva (D9), cámara (D16), varias fotos (D17) y logo (D21).

---

## 2. Qué se reutiliza de la fase 1 y qué falta

| Pieza                                                                                         | Estado                                                    | Uso en la fase 2                                                                     |
| --------------------------------------------------------------------------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `TenantDb.run`, `Tx`                                                                          | Existe                                                    | Lecturas                                                                             |
| `BusinessAccessService.write` (bloquea el negocio y repite los controles)                     | Existe                                                    | Toda escritura                                                                       |
| `RoutePolicy` `business` con `action`, `store`, `module`, `account`                           | Existe                                                    | Rutas (sección 8)                                                                    |
| `parseBody` con `whitelist` y `forbidNonWhitelisted` (también para la consulta)               | Existe                                                    | DTO y filtros (R9)                                                                   |
| `isUniqueViolation(error, constraint)`                                                        | Existe                                                    | Nombres repetidos (no sirve para leer al dueño de un código: 9.1)                    |
| `AuditService.record`, `memberActor`, `AUDIT_ALLOWED_FIELDS`                                  | Existe                                                    | Sección 11                                                                           |
| `can`, `isAction`, `nameKey`, `isNameTaken`, `cleanLine`, `cleanText`                         | Existe                                                    | Permisos y nombres                                                                   |
| `CursorQuery`, `Page`, `PAGE_LIMIT_MAX = 100`; cursor de `audit-cursor.ts` como modelo        | Existe                                                    | Listado                                                                              |
| `RevisionConflictDetails`, `INVALID_REQUEST`                                                  | Existe                                                    | `*_CHANGED`, falta de `Content-Length`                                               |
| Arnés de aislamiento (`ISOLATION_CASES`, `FOREIGN_PARAMS`, `foreignInBody`, `snapshot`)       | Existe                                                    | Sección 13                                                                           |
| `verify-database.sql`: `erp_platform` sin nada fuera de su lista                              | Existe                                                    | Las tablas nuevas quedan cerradas a la plataforma sin cambiarlo **[Verificado dba]** |
| Buckets privado y público, acceso web solo al público, `media.<dominio>` en Caddy, humo de S3 | Existe (fase 0)                                           | Fotos                                                                                |
| CSP con `img-src https://media.<dominio>` (solo en producción)                                | Existe                                                    | Fotos en la web                                                                      |
| Extensiones: solo `btree_gist` (no hay `pg_trgm` ni `unaccent`)                               | Verificado                                                | Búsqueda sin trigramas (9.3)                                                         |
| Llave de Garage de la api, cliente S3 y variables en `apiEnvSchema` y `compose.yaml`          | **No existe**                                             | T2.5a                                                                                |
| `sharp`, `@aws-sdk/client-s3`                                                                 | **No existe** (dependencias nuevas, se aprueban en T2.5a) | T2.5a                                                                                |
| Cuerpo binario en una ruta (`Route.body: 'image'`)                                            | **No existe**                                             | T2.5b                                                                                |
| Límite `photos` en `LIMITS`                                                                   | **No existe**                                             | T2.5b                                                                                |
| Imagen de Garage en `apps/api/test/support/images.ts`                                         | **No existe**                                             | T2.5a                                                                                |
| Arnés con consulta (`?code=`) y con cuerpo binario                                            | **No existe**                                             | T2.4, T2.5b                                                                          |
| `lib/api.ts` con cuerpo binario y plazo propio (hoy solo JSON y 20 s)                         | **No existe**                                             | T2.6                                                                                 |
| Guardas de la web por prefijo de ruta (hoy ruta exacta)                                       | **No existe**                                             | T2.6                                                                                 |

---

## 3. Modelo de datos

El SQL de esta sección es el que dba corrigió y probó **[Verificado dba]**, salvo donde se indica.

### 3.1 Convenciones nuevas [Propuesto]

Se mantienen las de la fase 1: `uuidv7()`, `created_at` y `updated_at` `NOT NULL DEFAULT now()` (la api fija `updated_at` en cada `UPDATE`), `revision int NOT NULL DEFAULT 1` con `UPDATE` condicional, listas cerradas como `text` con `CHECK`, permisos concedidos uno a uno. Además:

- **Política, igual en las cuatro tablas** **[Decidido]**:

```sql
ALTER TABLE <t> ENABLE ROW LEVEL SECURITY;
ALTER TABLE <t> FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON <t> TO erp_app
  USING      (business_id = nullif(current_setting('app.business_id', true), '')::uuid)
  WITH CHECK (business_id = nullif(current_setting('app.business_id', true), '')::uuid);
```

- **Dinero:** `integer` (int4), no `bigint`: un precio unitario cabe de sobra (tope 999 999 999) y `pg` entrega `int8` como texto. Las sumas de documentos (fase 4) sí usarán `bigint`. Siempre con `currency text NOT NULL DEFAULT 'CLP' CHECK (currency = 'CLP')` **[Decidido]**.
- **Cantidades:** enteros en la unidad base (unidades, g, ml) **[Decidido]**. Precio y costo, por unidad de venta (0.4, punto 3).
- **Referencias dentro del negocio:** clave foránea compuesta `(business_id, x_id)` hacia `UNIQUE (business_id, id)` **[Decidido]** (R1). Una fila de A no puede apuntar a una de B, aunque las claves foráneas no apliquen RLS **[Verificado dba]**. Con `category_id` nula la clave no se comprueba (`MATCH SIMPLE`), que es lo buscado **[Verificado dba]**.
- **Nombres estables** para cada restricción que la api traduce a un código.
- **Nada se borra** salvo códigos de barras y precios por local (son asignaciones; su historia queda en la auditoría).

### 3.2 `categories` (0012)

| Columna                    | Tipo          | Restricciones                                    |
| -------------------------- | ------------- | ------------------------------------------------ |
| `id`                       | `uuid`        | PK, `DEFAULT uuidv7()`                           |
| `business_id`              | `uuid`        | `NOT NULL`, FK `businesses`                      |
| `name`                     | `text`        | `NOT NULL`, `categories_name_check`: 1 a 60      |
| `name_key`                 | `text`        | `NOT NULL`, `categories_name_key_check`: `<> ''` |
| `active`                   | `boolean`     | `NOT NULL DEFAULT true`                          |
| `revision`                 | `int`         | `NOT NULL DEFAULT 1`                             |
| `created_at`, `updated_at` | `timestamptz` | `NOT NULL DEFAULT now()`                         |

- `categories_business_id_id_key UNIQUE (business_id, id)`.
- `categories_business_id_name_key_key UNIQUE (business_id, name_key)` → 409 `CATEGORY_NAME_TAKEN` (D13).
- `erp_app`: `SELECT, INSERT, UPDATE (name, name_key, active, revision, updated_at)`. Sin `DELETE`. `erp_platform`: nada.

### 3.3 `catalog_items` (0013)

| Columna                                         | Tipo y restricción                                                                                   | Producto              | Servicio              |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------- | --------------------- | --------------------- |
| `id`                                            | `uuid` PK `DEFAULT uuidv7()`                                                                         |                       |                       |
| `business_id`                                   | `uuid NOT NULL` FK `businesses`                                                                      |                       |                       |
| `kind`                                          | `text NOT NULL`, `catalog_items_kind_check`: `IN ('product','service')`                              | `product`             | `service`             |
| `category_id`                                   | `uuid`; `catalog_items_category_fkey`: `(business_id, category_id)` → `categories (business_id, id)` | opcional              | opcional              |
| `name`                                          | `text NOT NULL`, 1 a 120                                                                             |                       |                       |
| `name_key`                                      | `text NOT NULL`, `<> ''`                                                                             |                       |                       |
| `price`                                         | `integer`, `BETWEEN 0 AND 999999999`                                                                 | obligatorio           | nulo = «a cotizar»    |
| `tax_rate`                                      | `smallint NOT NULL DEFAULT 19`, `IN (0, 19)` (D1)                                                    |                       |                       |
| `currency`                                      | `text NOT NULL DEFAULT 'CLP'`, `= 'CLP'`                                                             |                       |                       |
| `active`                                        | `boolean NOT NULL DEFAULT true`                                                                      |                       |                       |
| `sku`                                           | `text`, `~ '^[A-Z0-9][A-Z0-9._/-]{0,39}$'`                                                           | opcional              | nulo                  |
| `unit`                                          | `text`, `IN ('unit','kg','l')`                                                                       | obligatorio           | nulo                  |
| `min_stock`                                     | `integer`, `>= 0`, unidad base                                                                       | obligatorio (0)       | nulo                  |
| `cost`                                          | `integer`, `BETWEEN 0 AND 999999999`, neto por unidad de venta (D6)                                  | opcional              | nulo                  |
| `tracks_expiry`                                 | `boolean`                                                                                            | obligatorio (`false`) | nulo                  |
| `duration_minutes`                              | `smallint`, `BETWEEN 1 AND 1440`                                                                     | nulo                  | obligatorio           |
| `buffer_before_minutes`, `buffer_after_minutes` | `smallint`, `BETWEEN 0 AND 240`                                                                      | nulo                  | obligatorio (0)       |
| `requires_deposit`                              | `boolean`                                                                                            | nulo                  | obligatorio (`false`) |
| `photo_key`                                     | `text`, ver `catalog_items_photo_key_check`                                                          | opcional              | opcional              |
| `revision`                                      | `int NOT NULL DEFAULT 1`                                                                             |                       |                       |
| `created_at`, `updated_at`                      | `timestamptz NOT NULL DEFAULT now()`                                                                 |                       |                       |

Restricciones:

- `catalog_items_business_id_id_key UNIQUE (business_id, id)`.
- `catalog_items_name_key UNIQUE NULLS NOT DISTINCT (business_id, kind, category_id, name_key)` → 409 `PRODUCT_NAME_TAKEN` o `SERVICE_NAME_TAKEN` (D7). Los ítems sin categoría forman un grupo; producto y servicio pueden llamarse igual **[Verificado dba]**.
- `catalog_items_business_id_sku_key UNIQUE (business_id, sku)` → 409 `SKU_TAKEN` (varios nulos se permiten).
- `catalog_items_photo_key_check` (corrección de dba: la versión anterior aceptaba la ruta de **otro** negocio):

```sql
CHECK (
  starts_with(photo_key, 'businesses/' || business_id::text || '/catalog/')
  AND photo_key ~ '^businesses/[0-9a-f-]{36}/catalog/[A-Za-z0-9_-]{22}$'
)
```

- `catalog_items_kind_fields_check`: cada tipo con sus columnas y las del otro nulas:

```sql
CHECK (
  (kind = 'product'
     AND price IS NOT NULL AND unit IS NOT NULL AND min_stock IS NOT NULL
     AND tracks_expiry IS NOT NULL
     AND duration_minutes IS NULL AND buffer_before_minutes IS NULL
     AND buffer_after_minutes IS NULL AND requires_deposit IS NULL)
  OR
  (kind = 'service'
     AND duration_minutes IS NOT NULL AND buffer_before_minutes IS NOT NULL
     AND buffer_after_minutes IS NOT NULL AND requires_deposit IS NOT NULL
     AND sku IS NULL AND unit IS NULL AND min_stock IS NULL AND cost IS NULL
     AND tracks_expiry IS NULL)
)
```

Índices:

- `catalog_items_business_name_idx (business_id, name_key, id)`: listado sin filtro de tipo (lo agregó dba).
- `catalog_items_business_kind_name_idx (business_id, kind, name_key, id)`.
- `catalog_items_business_category_name_idx (business_id, category_id, name_key, id)`.
- Un `name_key` de 360 caracteres de 4 bytes cabe en los índices **[Verificado dba]**.

`erp_app`: `SELECT, INSERT, UPDATE (category_id, name, name_key, price, tax_rate, active, sku, unit, min_stock, cost, tracks_expiry, duration_minutes, buffer_before_minutes, buffer_after_minutes, requires_deposit, photo_key, revision, updated_at)`. **Sin** `UPDATE` de `kind` (D15), `currency` ni `business_id`. Sin `DELETE`. `erp_platform`: nada **[Verificado dba]**.

### 3.4 `item_barcodes` (0014)

| Columna       | Tipo          | Restricciones                                                                                                  |
| ------------- | ------------- | -------------------------------------------------------------------------------------------------------------- |
| `business_id` | `uuid`        | `NOT NULL`                                                                                                     |
| `code`        | `text`        | `NOT NULL`, `item_barcodes_code_check`: `code ~ '^[0-9]{8}([0-9]{5})?$'` (8 o 13 dígitos, ya normalizado: D14) |
| `item_id`     | `uuid`        | `NOT NULL`, `item_barcodes_item_fkey`: `(business_id, item_id)` → `catalog_items (business_id, id)`            |
| `created_at`  | `timestamptz` | `NOT NULL DEFAULT now()`                                                                                       |

- `item_barcodes_pkey PRIMARY KEY (business_id, code)` → 409 `BARCODE_TAKEN` **[Decidido: único por negocio]**. El UPC-A llega ya convertido a EAN-13, así que la restricción lo compara bien (R11).
- Índice `item_barcodes_business_item_idx (business_id, item_id)`.
- Solo productos: lo comprueba la api (el tipo no cambia, no hay carrera que cubrir).
- `erp_app`: `SELECT, INSERT, DELETE`. Sin `UPDATE`.

### 3.5 `store_prices` (0015)

| Columna                              | Tipo                                 | Restricciones                                                                                                                                                                          |
| ------------------------------------ | ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `business_id`, `store_id`, `item_id` | `uuid NOT NULL`                      | `store_prices_pkey PRIMARY KEY (business_id, store_id, item_id)`; `store_prices_store_fkey` → `stores (business_id, id)`; `store_prices_item_fkey` → `catalog_items (business_id, id)` |
| `price`                              | `integer NOT NULL`                   | `BETWEEN 0 AND 999999999`                                                                                                                                                              |
| `currency`                           | `text NOT NULL DEFAULT 'CLP'`        | `= 'CLP'`                                                                                                                                                                              |
| `created_at`, `updated_at`           | `timestamptz NOT NULL DEFAULT now()` |                                                                                                                                                                                        |

- Índice `store_prices_business_item_idx (business_id, item_id)`.
- Sin fila = rige el precio del catálogo; quitar el precio propio = `DELETE` **[Decidido]**.
- `erp_app`: `SELECT, INSERT, UPDATE (price, updated_at), DELETE`.
- Precio efectivo: `store_prices.price ?? catalog_items.price` (6.3). Un servicio «a cotizar» con precio propio en un local queda con precio en ese local **[Propuesto]**.

### 3.6 Notas de dba para fases siguientes

- **Bloqueos por columnas únicas.** Un `UPDATE` que cambia una columna de un índice único (`name_key`, `sku`) toma un bloqueo más fuerte que `FOR NO KEY UPDATE`, que choca con el `FOR KEY SHARE` que toman las claves foráneas al insertar filas que apuntan al ítem. En las fases 3 y 4, renombrar un producto bloqueará por un instante los movimientos o ventas que lo referencian. T3.0 y T4.0 lo tienen en cuenta.
- **Categoría inactiva.** Que no reciba ítems nuevos lo protege solo el bloqueo del negocio de `write`. Si T4.0 deja de bloquear el negocio en cada escritura, la lectura de la categoría debe pasar a `FOR SHARE`.

### 3.7 Lo que se agrega a las pruebas existentes

- `access-tables.int-spec.ts`: permisos por columna y políticas de las cuatro tablas.
- `verify-database.sql`: sin cambios; con 0012–0015 sigue limpio y detecta una política sin `TO`/`nullif` o un `GRANT` a `erp_platform` **[Verificado dba]**.
- `business-api.ts` → `snapshot()`: agrega `categories`, `catalog_items`, `item_barcodes` y `store_prices`.

---

## 4. Orden de las migraciones

| N.º  | Archivo                         | Tarea | Contenido                                                                       |
| ---- | ------------------------------- | ----- | ------------------------------------------------------------------------------- |
| 0012 | `0012_create_categories.sql`    | T2.2  | `categories`                                                                    |
| 0013 | `0013_create_catalog_items.sql` | T2.2  | `catalog_items` con `photo_key` (T2.5 no necesita migración) y sus tres índices |
| 0014 | `0014_create_item_barcodes.sql` | T2.2  | `item_barcodes`                                                                 |
| 0015 | `0015_create_store_prices.sql`  | T2.2  | `store_prices`                                                                  |

Cada una con RLS activada, forzada, su política y sus `GRANT` en el mismo archivo **[Decidido]**; ninguna rellena datos. Si se aprueba la alternativa de D21, el logo va en `0016_add_business_logo.sql`.

**Deshacer (solo para desarrollo):** `DROP TABLE store_prices, item_barcodes, catalog_items, categories` en ese orden y borrar las filas de 0012–0015 de `erp_migrations.applied_migrations` (si no, el migrador detecta que faltan). Fuera de un entorno local, **solo con confirmación explícita y un respaldo probado**; lo normal es corregir con una migración nueva **[Decidido: migraciones solo se agregan]**.

---

## 5. Permisos

### 5.1 Acciones nuevas en `PERMISSIONS` [Por aprobar D3, D5]

| Acción                       | Roles                       | Para                                                                                 |
| ---------------------------- | --------------------------- | ------------------------------------------------------------------------------------ |
| `catalog.view`               | todos                       | Ver categorías, ítems, códigos, precios por local de sus locales y buscar por código |
| `catalog.manage`             | `owner`, `manager`          | Crear y editar categorías, ítems, códigos y fotos (además, todos los locales: 5.2)   |
| `catalog.cost.view`          | `owner`, `manager`, `stock` | Recibir `cost`                                                                       |
| `catalog.store_price.manage` | `owner`, `manager`          | Fijar o quitar el precio propio de un local al que llega                             |

### 5.2 Límite por local y cajero activo

```ts
/** Puede cambiar el catálogo de todo el negocio: rol y todos los locales (D3). */
export function canManageCatalog(member: {
  readonly roles: readonly Role[];
  readonly storeIds: readonly string[];
}): boolean;
```

- Rutas del catálogo general: política `{ action: 'catalog.manage', account: true }` **[Por aprobar D4]**; dentro de `write`, además `canManageCatalog(current)`, o 403 `FORBIDDEN_ROLE`.
- Precio por local (R2): **solo** en rutas con `:storeId` y `store: true`, que comprueban que la persona llegue a ese local (404 `STORE_NOT_FOUND`) y que esté activo al escribir (409 `STORE_INACTIVE`) **[Verificado en `evaluate`]**; con `account: true` (D4). Ningún cuerpo ni consulta lleva un `storeId`.
- `cost` se **omite** de toda respuesta sin `catalog.cost.view` (R9). Quien puede escribirlo (D3) siempre puede verlo.

---

## 6. Reglas compartidas (`@app/utils`)

Funciones puras, sin dependencias, cobertura del 100 % en dinero, impuestos y códigos **[Decidido]**.

### 6.1 Nombres (`text.ts`, `name.ts`)

```ts
/**
 * Indica si el texto tiene al menos un carácter visible: letra, número,
 * puntuación o símbolo, sin contar el braille en blanco (U+2800), los de uso
 * privado (\p{Co}), los no asignados (\p{Cn}) ni las marcas sin letra (una
 * tilde suelta). Se usa después de `cleanLine`.
 */
export function hasVisibleText(value: string): boolean;
```

- Los DTO de nombres validan `cleanLine` → `hasVisibleText` → largo. Un nombre que se ve vacío → 400 `VALIDATION_FAILED`.
- **[Propuesto]** aplicarlo también a los nombres de negocio, local y persona de la fase 1 (lo pendiente de T1.1). Cambia DTO aprobados, sin migración.
- **`name_key` y Unicode (0.4, punto 1) [Propuesto]:** `NAME_KEY_UNICODE_VERSION = '17.0'` en `name.ts` y una prueba que falla si `process.versions.unicode` es otra. El comando que recalcula (`names:rekey`: enumera negocios con `erp_platform`, recalcula en cada negocio con `erp_app` y **reporta** choques sin resolverlos) va a `later.md`, «antes de actualizar Node».

### 6.2 Códigos de barras (`barcode.ts`, nuevo)

```ts
/** EAN-8, UPC-A o EAN-13 con su dígito verificador (GS1, módulo 10). */
export function isValidBarcode(code: string): boolean;

/**
 * Forma en que se guarda y se compara: solo dígitos; un UPC-A pasa a EAN-13
 * con un 0 adelante; EAN-8 y EAN-13 quedan igual.
 *
 * @returns `null` si no es un código válido (también UPC-E y códigos internos).
 */
export function normalizeBarcode(code: string): string | null;
```

Casos: dígito correcto e incorrecto en cada largo, espacios en los bordes, letras, largos 7, 9 a 11 y 14, UPC-A y su EAN-13 dan lo mismo, un EAN-13 que empieza con `2` es válido (D8). `parseScaleBarcode()` **no** se implementa (D8).

### 6.3 Impuestos y precio (`tax.ts`, `price.ts`, nuevos)

```ts
export interface TaxSplit {
  readonly gross: number; // con IVA
  readonly net: number;
  readonly tax: number; // gross - net
}

/**
 * Separa neto e impuesto de un monto con IVA incluido, en enteros:
 * net = round(gross × 100 / (100 + taxRate)), la mitad lejos del cero (puede
 * ser negativo, en devoluciones); tax = gross − net.
 *
 * @throws {RangeError} Si `gross` no es un entero seguro.
 */
export function splitTax(gross: number, taxRate: TaxRate): TaxSplit;

/** Impuestos de un documento: suma por tasa y separa una vez por tasa [Decidido]. */
export function splitDocumentTax(
  lines: readonly { readonly amount: number; readonly taxRate: TaxRate }[],
): {
  gross: number;
  net: number;
  tax: number;
  exempt: number;
  byRate: (TaxSplit & { taxRate: TaxRate })[];
};

/** Precio que rige en un local: el propio del local o, si no hay, el del catálogo. */
export function effectivePrice(
  catalogPrice: number | null,
  storePrice: number | null | undefined,
): number | null;
```

- Con 19 % nunca hay empate (119 es impar), así que el modo de redondeo solo importará con otra tasa. Casos: 1190 → 1000 + 190; 1000 → 840 + 160; 1 → 1 + 0; 0; negativos; tasa 0; ambas tasas; un documento cuya suma por línea difiere de la separación única.
- **[Sin verificar]** que el SII calcule así el neto de una boleta; se confirma al decidir la boleta electrónica (decisión abierta 1).

### 6.4 Cantidades (`quantity.ts`, nuevo)

```ts
/** `'1,5'` kg → 1500 (gramos). @returns `null` si no es válida para esa unidad. */
export function parseQuantity(input: string, unit: ProductUnit): number | null;
/** 1500, `'kg'` → `'1,5 kg'`; 3, `'unit'` → `'3'`. */
export function formatQuantity(quantity: number, unit: ProductUnit): string;
```

`unit` admite solo enteros; `kg` y `l`, hasta 3 decimales con coma.

### 6.5 Permisos y origen de las fotos

- Las cuatro acciones de 5.1 y `canManageCatalog`.
- `mediaOrigin(appUrl)` se **mueve** de `apps/web/app/lib/csp.ts` a `@app/utils`, para que la api y la CSP usen la misma regla (R14, 10.4).

---

## 7. Contratos (`@app/types`)

T2.1 los crea en `packages/types/src/catalog.ts` y amplía `errors.ts` y `audit.ts`.

### 7.1 Constantes

```ts
export const ITEM_KINDS = ['product', 'service'] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];
export const PRODUCT_UNITS = ['unit', 'kg', 'l'] as const;
export type ProductUnit = (typeof PRODUCT_UNITS)[number];
/** Unidades base por unidad de venta: unidades, gramos o mililitros. */
export const UNIT_BASE_FACTOR = { unit: 1, kg: 1000, l: 1000 } as const;
export const TAX_RATES = [19, 0] as const; // D1
export type TaxRate = (typeof TAX_RATES)[number];
export const MAX_PRICE = 999_999_999;
export const CATEGORY_NAME_MAX = 60;
export const ITEM_NAME_MAX = 120;
export const SKU_MAX = 40;
export const MAX_BARCODES_PER_ITEM = 10;
export const SERVICE_DURATION_MAX = 1440;
export const SERVICE_BUFFER_MAX = 240;
export const CATALOG_QUERY_MAX = 100; // R12; la página usa PAGE_LIMIT_MAX = 100
export const PHOTO_MAX_BYTES = 8 * 1024 * 1024; // [Decidido]
export const PHOTO_CONTENT_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;
```

### 7.2 DTO

```ts
export interface CategoryDto {
  id: Uuid;
  name: string;
  active: boolean;
  revision: number;
}
export interface CreateCategoryRequest {
  name: string;
}
export interface UpdateCategoryRequest {
  name?: string;
  active?: boolean;
  revision: number;
}

export interface CatalogPhotoDto {
  thumbnailUrl: string;
  fullUrl: string;
}

interface CatalogItemBase {
  id: Uuid;
  name: string;
  categoryId: Uuid | null;
  taxRate: TaxRate;
  currency: 'CLP';
  active: boolean;
  photo: CatalogPhotoDto | null;
  /** Sube con cada cambio de datos o códigos; no con la foto ni con precios por local. */
  revision: number;
}

export interface ProductDto extends CatalogItemBase {
  kind: 'product';
  /** Con IVA, por unidad de venta (catálogo). */
  price: number;
  sku: string | null;
  unit: ProductUnit;
  /** En unidad base (unidades, g o ml). */
  minStock: number;
  tracksExpiry: boolean;
  /** Normalizados (D14), ordenados. */
  barcodes: string[];
  /** Neto por unidad de venta. Solo con `catalog.cost.view`; si no, la propiedad no viaja. */
  cost?: number | null;
}

export interface ServiceDto extends CatalogItemBase {
  kind: 'service';
  /** `null`: «a cotizar». */
  price: number | null;
  durationMinutes: number;
  bufferBeforeMinutes: number;
  bufferAfterMinutes: number;
  requiresDeposit: boolean;
}

export type CatalogItemDto = ProductDto | ServiceDto;

/** Fila del listado: el ítem más el precio que rige y de dónde sale. */
export type CatalogItemRowDto = CatalogItemDto & {
  /** En `GET …/stores/:storeId/catalog/items`, el del local; sin local, el del catálogo. */
  effectivePrice: number | null;
  priceSource: 'store' | 'catalog';
};

/** Detalle: además, los precios propios de los locales a los que llega la persona. */
export type CatalogItemDetailDto = CatalogItemDto & {
  storePrices: StorePriceDto[];
};

export interface CreateProductRequest {
  kind: 'product';
  name: string;
  categoryId?: Uuid | null;
  price: number;
  taxRate?: TaxRate; // 19
  sku?: string | null;
  unit?: ProductUnit; // 'unit'
  minStock?: number; // 0
  cost?: number | null; // D6
  tracksExpiry?: boolean; // false
  /** Se guardan en la misma transacción que el producto: o todo o nada. */
  barcodes?: string[];
}

export interface CreateServiceRequest {
  kind: 'service';
  name: string;
  categoryId?: Uuid | null;
  price: number | null;
  taxRate?: TaxRate;
  durationMinutes: number;
  bufferBeforeMinutes?: number; // 0
  bufferAfterMinutes?: number; // 0
  requiresDeposit?: boolean; // false
}

export type CreateCatalogItemRequest =
  CreateProductRequest | CreateServiceRequest;
/** Sin `kind` (D15). `barcodes`, si viene, es la lista completa. */
export type UpdateProductRequest = Partial<
  Omit<CreateProductRequest, 'kind'>
> & { active?: boolean; revision: number };
export type UpdateServiceRequest = Partial<
  Omit<CreateServiceRequest, 'kind'>
> & { active?: boolean; revision: number };

export interface CatalogItemQuery extends CursorQuery {
  /** Nombre (contiene, con `nameKey`), `sku` exacto o código de barras exacto. Hasta 100. */
  q?: string;
  /** Solo el código de barras, exacto (normalizado). Uno inválido da una página vacía. */
  barcode?: string;
  kind?: ItemKind;
  /** `'none'`: sin categoría. Una categoría ajena o inexistente da una página vacía. */
  categoryId?: Uuid | 'none';
  /** Por defecto `'true'`. */
  active?: 'true' | 'false' | 'all';
}

export interface StorePriceDto {
  storeId: Uuid;
  itemId: Uuid;
  price: number;
  currency: 'CLP';
}
export interface SetStorePriceRequest {
  price: number;
}

export interface CatalogLookupQuery {
  code: string;
}
export interface CatalogLookupResponse {
  item: ProductDto;
  price: number;
  priceSource: 'store' | 'catalog';
}
```

- El filtro por local de la pantalla (ux) **no** es un `storeId` en la consulta: es la ruta del local (8), que comprueba el acceso por la política (R2).
- La api valida el alta leyendo primero `kind` y aplicando `CreateProductDto` o `CreateServiceDto` con `parseBody` (`forbidNonWhitelisted`): un servicio con `barcodes` → 400 `VALIDATION_FAILED`.
- Errores de validación de un código: `details.fields[].path` con su índice (`barcodes.2`).

### 7.3 Errores nuevos (`API_ERROR_STATUS`)

| Código                                     | Estado | Cuándo                                                                                    | `details`                                                                       |
| ------------------------------------------ | ------ | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `CATEGORY_NOT_FOUND`                       | 404    | Categoría que no es del negocio (ruta o cuerpo)                                           | —                                                                               |
| `ITEM_NOT_FOUND`                           | 404    | Ítem ajeno o inexistente; código sin producto en la búsqueda por código                   | —                                                                               |
| `CATEGORY_NAME_TAKEN`                      | 409    | Nombre repetido                                                                           | —                                                                               |
| `PRODUCT_NAME_TAKEN`, `SERVICE_NAME_TAKEN` | 409    | Nombre repetido en la categoría y el tipo (D7)                                            | —                                                                               |
| `SKU_TAKEN`                                | 409    | `sku` de otro ítem                                                                        | `{ itemId: Uuid }`                                                              |
| `BARCODE_TAKEN`                            | 409    | Código de otro producto **[Decidido]**                                                    | `BarcodeTakenDetails { barcode: string; index: number; itemId: Uuid }`          |
| `CATEGORY_CHANGED`, `ITEM_CHANGED`         | 409    | Revisión vieja                                                                            | `RevisionConflictDetails`                                                       |
| `CATEGORY_INACTIVE`                        | 409    | Asignar un ítem a una categoría inactiva (D13)                                            | —                                                                               |
| `INVALID_IMAGE`                            | 400    | Bytes que no son JPEG, PNG o WebP, dañados, con demasiados píxeles o que tardan demasiado | `InvalidImageDetails { reason: 'format' \| 'unreadable' \| 'too_many_pixels' }` |

Se reutilizan: `VALIDATION_FAILED`, `INVALID_REQUEST` (foto sin `Content-Length`), `FORBIDDEN_ROLE` (D3), `ACCOUNT_REQUIRED` (D4), `STORE_NOT_FOUND`, `STORE_INACTIVE`, `BUSINESS_SUSPENDED`, `PAYLOAD_TOO_LARGE`, `UNSUPPORTED_MEDIA_TYPE`, `TOO_MANY_REQUESTS`, `SERVICE_UNAVAILABLE` (Garage no responde). Los ids en `details` son del mismo negocio.

---

## 8. Rutas

Todas bajo `/api/businesses/:businessId` (abajo, `B`). Ninguna exige módulo **[Decidido]**. Las que escriben llevan `account: true` **[Por aprobar D4]**.

| Método y ruta                                          | Política `business`                                                | Entrada → salida                                                              | Errores propios                                                                                                           | Tarea                |
| ------------------------------------------------------ | ------------------------------------------------------------------ | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| `GET B/catalog/categories`                             | `catalog.view`                                                     | → 200 `CategoryDto[]` (también inactivas)                                     | —                                                                                                                         | T2.3                 |
| `POST B/catalog/categories`                            | `catalog.manage`, `account`                                        | `CreateCategoryRequest` → 201 `CategoryDto`                                   | `CATEGORY_NAME_TAKEN`                                                                                                     | T2.3                 |
| `PATCH B/catalog/categories/:categoryId`               | `catalog.manage`, `account`                                        | `UpdateCategoryRequest` → 200 `CategoryDto`                                   | `CATEGORY_NOT_FOUND`, `CATEGORY_CHANGED`, `CATEGORY_NAME_TAKEN`                                                           | T2.3                 |
| `GET B/catalog/items`                                  | `catalog.view`                                                     | `CatalogItemQuery` → 200 `Page<CatalogItemRowDto>` (`priceSource: 'catalog'`) | —                                                                                                                         | T2.3                 |
| `POST B/catalog/items`                                 | `catalog.manage`, `account`                                        | `CreateCatalogItemRequest` → 201 `CatalogItemDto`                             | `CATEGORY_NOT_FOUND`, `CATEGORY_INACTIVE`, `*_NAME_TAKEN`, `SKU_TAKEN`, `BARCODE_TAKEN`                                   | T2.3 (códigos: T2.4) |
| `GET B/catalog/items/:itemId`                          | `catalog.view`                                                     | → 200 `CatalogItemDetailDto`                                                  | `ITEM_NOT_FOUND`                                                                                                          | T2.3 (precios: T2.4) |
| `PATCH B/catalog/items/:itemId`                        | `catalog.manage`, `account`                                        | `UpdateProductRequest \| UpdateServiceRequest` → 200 `CatalogItemDto`         | `ITEM_NOT_FOUND`, `ITEM_CHANGED`, `CATEGORY_NOT_FOUND`, `CATEGORY_INACTIVE`, `*_NAME_TAKEN`, `SKU_TAKEN`, `BARCODE_TAKEN` | T2.3 (códigos: T2.4) |
| `PUT B/catalog/items/:itemId/photo`                    | `catalog.manage`, `account`; ruta de imagen (D18); límite `photos` | bytes → 200 `CatalogItemDto`                                                  | `ITEM_NOT_FOUND`, `INVALID_IMAGE`                                                                                         | T2.5b                |
| `DELETE B/catalog/items/:itemId/photo`                 | `catalog.manage`, `account`                                        | → 200 `CatalogItemDto`                                                        | `ITEM_NOT_FOUND`                                                                                                          | T2.5b                |
| `GET B/stores/:storeId/catalog/items`                  | `catalog.view`, `store`                                            | `CatalogItemQuery` → 200 `Page<CatalogItemRowDto>` (precio del local)         | —                                                                                                                         | T2.4                 |
| `PUT B/stores/:storeId/catalog/items/:itemId/price`    | `catalog.store_price.manage`, `store`, `account`                   | `SetStorePriceRequest` → 200 `StorePriceDto`                                  | `ITEM_NOT_FOUND`                                                                                                          | T2.4                 |
| `DELETE B/stores/:storeId/catalog/items/:itemId/price` | `catalog.store_price.manage`, `store`, `account`                   | → 204 (también si no había)                                                   | `ITEM_NOT_FOUND`                                                                                                          | T2.4                 |
| `GET B/stores/:storeId/catalog/lookup`                 | `catalog.view`, `store`                                            | `CatalogLookupQuery` → 200 `CatalogLookupResponse`                            | `ITEM_NOT_FOUND`                                                                                                          | T2.4                 |

- El `PATCH` del ítem elige el DTO según el `kind` **guardado**.
- Los códigos van dentro del ítem (lista completa), no como rutas propias **[Propuesto]**: el alta con códigos es atómica, el cambio es una sola revisión y una sola entrada de auditoría.
- La búsqueda exacta por código tiene dos formas: `barcode` en el listado (pantalla) y `lookup` en un local (caja). Ninguna usa `:code` en la ruta.
- **Revisión (ux):** sube con datos y códigos (`PATCH`); **no** sube con la foto ni con precios por local, para que subir una foto o cambiar el precio de un local no deje en conflicto un formulario abierto **[Propuesto]**.
- **Límite `photos`** **[Propuesto]** (R7): `[DEFAULT_RULE, { by: 'user', max: 30, windowMs: 15 * MINUTE }, { by: 'business', max: 120, windowMs: HOUR, shared: true }]`. El resto usa el general.

---

## 9. Flujos y concurrencia

### 9.1 Crear y editar (T2.3, T2.4)

Dentro de `access.write` (negocio bloqueado, controles repetidos):

1. `canManageCatalog(current)` o 403 `FORBIDDEN_ROLE`.
2. Categoría indicada: del negocio (`CATEGORY_NOT_FOUND`) y, si es nueva o cambia, activa (`CATEGORY_INACTIVE`).
3. Edición: ítem del negocio (`ITEM_NOT_FOUND`) y `revision` igual a la leída (`ITEM_CHANGED` con `currentRevision`). Sin cambios: misma respuesta, sin subir la revisión ni auditar.
4. `name_key = nameKey(name)`; `sku` en mayúsculas; códigos con `normalizeBarcode` (inválido o repetido en la lista → 400 `VALIDATION_FAILED` con `barcodes.<índice>`).
5. **`sku` antes de escribir:** `SELECT id FROM catalog_items WHERE business_id = $1 AND sku = $2 AND id <> $3`; si hay, 409 `SKU_TAKEN` con su `itemId`. Con el negocio bloqueado no hay carrera; la restricción queda como red (`isUniqueViolation` → 409 sin `itemId`).
6. `INSERT` o `UPDATE … WHERE business_id = $1 AND id = $2 AND revision = $3`. Nombre repetido: `isUniqueViolation(error, 'catalog_items_name_key')` → `PRODUCT_NAME_TAKEN` o `SERVICE_NAME_TAKEN` (no hace falta leer nada más; la transacción se deshace).
7. **Códigos** (corrección de dba: tras un error 23505 la transacción queda abortada y no se puede leer al dueño, 25P02 **[Verificado dba]**): se borran los que salen y cada nuevo se inserta con

```sql
INSERT INTO item_barcodes (business_id, code, item_id) VALUES ($1, $2, $3)
ON CONFLICT ON CONSTRAINT item_barcodes_pkey DO NOTHING
RETURNING code;
```

Sin fila devuelta: se lee `item_id` del código y se lanza 409 `BARCODE_TAKEN` con `barcode`, `index` e `itemId`; la transacción entera se deshace, así que **en un alta no queda nada creado** (ux: alta atómica) **[Verificado dba]**. 8. Auditoría (sección 11) y `COMMIT`.

### 9.2 Desactivar

`PATCH` con `active: false`. No cambia códigos, precios por local ni la foto (D19). Un producto inactivo sigue apareciendo en la búsqueda por código con `active: false`: la caja decide no venderlo. Una categoría desactivada conserva sus ítems (D13).

### 9.3 Listado y búsqueda (T2.3)

- Orden por `(name_key, id)` (D10); cursor opaco `base64url([nameKey, id])`, validado como el de la auditoría. Página de 1 a 100 (R12).
- `q` (hasta 100, `cleanLine`): coincide por código exacto (si `normalizeBarcode(q)` es válido), `sku = upper(q)` o `strpos(name_key, nameKey(q)) > 0`. Se usa `strpos` y no `LIKE`/`ILIKE`, así `%`, `_` y `\` no son comodines y no hay nada que escapar (R12). Si alguna consulta futura usa `LIKE`, debe escaparlos.
- `barcode`: solo coincidencia exacta del código normalizado.
- `categoryId=none`: `category_id IS NULL`.
- Rendimiento sin `pg_trgm` **[Verificado dba, medido]**: con el índice `catalog_items_business_name_idx`, la mayoría de las consultas mejoran, pero `categoryId=none` y una búsqueda **sin resultados** empeoran en páginas leídas (de 511 a 2256 y de 1092 a 20 295 _buffers_, respectivamente). T2.3 vuelve a medir con 20 000 ítems; si no alcanza, `pg_trgm` exige crear la extensión como superusuario y es una decisión aparte.
- El listado trae los códigos (`array_agg` en subconsulta), `effectivePrice`, `priceSource` y la miniatura. `cost` solo con `catalog.cost.view`.

### 9.4 Búsqueda por código para la caja (T2.4)

`GET …/stores/:storeId/catalog/lookup?code=`:

1. **(Cuando se decida D8)** balanza primero **[Decidido]**. No existe en esta fase.
2. `normalizeBarcode(code)`; si es `null`, 404 `ITEM_NOT_FOUND`.
3. Producto por `(business_id, code)`, precio propio del local si hay, y respuesta con `price` y `priceSource`.

### 9.5 Precio por local (T2.4)

`PUT`: `INSERT … ON CONFLICT (business_id, store_id, item_id) DO UPDATE` y auditoría `store_price.set`; el mismo precio no registra nada. `DELETE`: borra y audita `store_price.removed`; sin fila, 204 sin registrar. Gana el último (sin `revision`), con ambos cambios en la auditoría **[Propuesto]**.

### 9.6 Concurrencia

Toda escritura pasa por `write`, que bloquea la fila del negocio: dos cambios del catálogo del mismo negocio ocurren de a uno **[Verificado]**. Las restricciones únicas quedan como red. Pruebas con la carrera forzada:

| Caso                                                      | Resultado esperado                                              |
| --------------------------------------------------------- | --------------------------------------------------------------- |
| Dos altas con el mismo nombre en la misma categoría       | Una 201 y una 409 `PRODUCT_NAME_TAKEN`                          |
| Dos productos agregan el mismo código                     | Uno 200 y otro 409 `BARCODE_TAKEN`; el código queda en uno solo |
| Dos ediciones con la misma revisión                       | Una 200 y una 409 `ITEM_CHANGED`                                |
| Desactivar una categoría mientras se crea un ítem en ella | O el ítem queda creado antes, o 409 `CATEGORY_INACTIVE`         |
| Dos precios distintos para el mismo local e ítem          | Queda uno; dos entradas de auditoría coherentes                 |
| Dos fotos para el mismo ítem (T2.5b)                      | Queda una; los objetos de la otra se borran (10.3)              |

dba probó la concurrencia de los códigos y la lectura de la foto anterior con `RETURNING old.photo_key` **[Verificado dba]**; las carreras a través de la api las prueba cada tarea.

---

## 10. Fotos con Garage y sharp (T2.5a y T2.5b)

### 10.1 Infraestructura (T2.5a)

- **Dependencias nuevas** (se aprueban en la tarea): `sharp` (0.35.6 al 2026-12-01; **sin script de instalación**, con binarios en `@img/sharp-linuxmusl-x64` y `-arm64`, así que no necesita `allowBuilds` **[Verificado en el registro de npm]**) y `@aws-sdk/client-s3` **[Decidido en `CLAUDE.md`]**. No se agrega `file-type` ni `multer`.
- **[Sin verificar; T2.5a]** que `pnpm fetch` + `pnpm deploy --prod` incluyan el paquete `linuxmusl` correcto en `amd64` y `arm64` (buildx), y que sharp cargue en ambas.
- **Llave propia de la api (R6) [Propuesto]:** `garage-init.sh` crea una **segunda** llave con lectura y escritura **solo** sobre `S3_MEDIA_BUCKET`. La api recibe solo `S3_ENDPOINT` (`http://garage:3900` en Compose), `S3_REGION`, `S3_MEDIA_BUCKET`, `S3_MEDIA_ACCESS_KEY_ID` y `S3_MEDIA_SECRET_ACCESS_KEY` (en `apiEnvSchema`, `compose.yaml` y `.env.example`). Los workers no reciben ninguna variable `S3_*` en esta fase; la llave actual (ambos buckets) queda para el humo y, desde T4.9, para el bucket privado. Cambia la lista de variables de la api de `CLAUDE.md` (0.4, punto 7). La api ya está en la red `backend`, con Garage **[Verificado]**.
- **Cliente:** `forcePathStyle: true`, región de `S3_REGION`. **[Sin verificar; T2.5a]** que Garage v2.4.1 acepte las sumas de verificación que el SDK v3 envía por defecto; si no, `requestChecksumCalculation: 'WHEN_REQUIRED'` y `responseChecksumValidation: 'WHEN_REQUIRED'`.
- **Pruebas con Garage real:** `GARAGE_IMAGE = 'dxflrs/garage:v2.4.1'` en `test/support/images.ts` (la prueba de imágenes la compara con `compose.yaml`).
- `/api/health` **no** consulta Garage: si cae, solo fallan las fotos (503) **[Propuesto]**. Cada llamada lleva plazo propio (`withDeadline`, 10 s).
- **Memoria (R7):** `mem_limit` en el servicio `api` de `compose.yaml` **[Propuesto; el valor se mide en T2.5a con 4 subidas simultáneas de 8 MB]**.

### 10.2 Tubería de la imagen (T2.5a)

```ts
interface PhotoVariants {
  readonly thumb: Buffer;
  readonly full: Buffer;
} // WebP
/** @throws {ApiError} 400 `INVALID_IMAGE` con `reason`. */
function encodePhoto(input: Buffer): Promise<PhotoVariants>;
```

1. **Firma de bytes antes de sharp (R3):** JPEG `FF D8 FF`, PNG `89 50 4E 47 0D 0A 1A 0A`, WebP `RIFF????WEBP`. Lo demás (SVG, HTML, GIF, HEIC, PDF) → `format` **sin que sharp lo lea**: un SVG nunca llega a su intérprete.
2. `sharp(input, { limitInputPixels: 40_000_000, failOn: 'warning', autoOrient: true, pages: 1 })` y `.timeout({ seconds: 10 })` (R3). `failOn: 'warning'` es lo que la documentación aconseja con entradas no confiables; el límite por defecto sería 268 MP **[Verificado: documentación de sharp]**. Más píxeles → `too_many_pixels`; error de lectura o plazo vencido → `unreadable`.
3. Dos variantes WebP (calidad 80), `fit: 'inside'`, sin agrandar: miniatura de 256 px y completa de 1024 px de lado mayor **[Propuesto]**. Conservan la transparencia; de un WebP animado, el primer cuadro.
4. Salida **sin metadatos**: sharp no los copia salvo que se pida (`keepMetadata`/`withMetadata`), y el código no lo pide **[Sin verificar con un archivo; T2.5a lo prueba con una foto con GPS y orientación 6]**.
5. **Recursos (R7):** como mucho **dos** recodificaciones a la vez por proceso (semáforo); `sharp.cache(false)`.
6. **Errores (R15):** todo error de sharp o de S3 se envuelve en un `ApiError` (400 `INVALID_IMAGE` o 503 `SERVICE_UNAVAILABLE`); en el log va solo la clase y el código (`err.name`, `Code`, estado HTTP), nunca el mensaje, que puede repetir claves, rutas o la respuesta de Garage.

### 10.3 Subida (T2.5b)

**`Route.body: 'image'`** **[No existe; D18]** (R4):

- Los controles de sesión, negocio (rol, `account`, local), límites por IP, persona y negocio corren **antes** de leer el cuerpo, como hoy **[Verificado en `guardsFor`]**.
- Tipo: solo `PHOTO_CONTENT_TYPES` (si no, 415 `UNSUPPORTED_MEDIA_TYPE`). `Content-Length` obligatorio (si falta, 400 `INVALID_REQUEST`) y hasta 8 MB (si no, 413 **antes** de leer).
- Lectura con `express.raw({ type: PHOTO_CONTENT_TYPES, limit: '8mb' })`. El tipo enviado no decide nada más: el formato lo dan los bytes. **[Sin verificar; T2.5b]** que `express.raw` rechace por `Content-Length` sin leer, y que el proxy de Nitro pase el cuerpo binario intacto.

Orden, sin trabajo pesado con el negocio bloqueado (R8):

1. Lectura sin bloqueo: el ítem existe (`ITEM_NOT_FOUND`) y `canManageCatalog`. Un id falso no gasta CPU.
2. `encodePhoto` (10.2).
3. Clave nueva: `businesses/<businessId>/catalog/<22 caracteres base64url de 16 bytes aleatorios>`, **sin nada del nombre del archivo ni del ítem**. Objetos `<clave>/256.webp` y `<clave>/1024.webp` con `ContentType: image/webp` y `CacheControl: public, max-age=31536000, immutable` **[Decidido: clave aleatoria nueva por subida]**.
4. `access.write`: `UPDATE catalog_items SET photo_key = $new, updated_at = now() WHERE business_id = $1 AND id = $2 RETURNING old.photo_key` (PostgreSQL 18, compatible con los permisos por columna **[Verificado dba]**); sin fila, `ITEM_NOT_FOUND`. La revisión no sube (8). Auditoría `catalog_item.photo_changed`. `COMMIT`. El `CHECK` impide guardar una clave de otro negocio **[Verificado dba]**.
5. Si el paso 4 falla: borrar los objetos recién subidos (mejor esfuerzo) y propagar el error.
6. Después del `COMMIT`: borrar los objetos de `old.photo_key` (D19), mejor esfuerzo; un fallo queda en el log con la clave (solo ids). Si dos subidas compiten, la que confirma última borra la de la otra.

`DELETE …/photo`: igual con `photo_key = NULL` (`RETURNING old.photo_key`), auditoría, `COMMIT` y borrado.

**Huérfanos** (caída entre los pasos 3 y 4, o borrado fallido): objetos públicos sin enlace y sin datos del ítem. Barrido propuesto en `later.md`.

### 10.4 Servir las fotos

- **Una sola fuente para el origen (R14) [Propuesto]:** la api arma las URLs con `mediaOrigin(APP_URL)` de `@app/utils` (`https://media.<host>`), la misma regla que la CSP de la web aplica a `VITE_APP_URL`. `MEDIA_PUBLIC_URL` pasa a ser **solo una excepción de desarrollo** (la api la rechaza fuera de `NODE_ENV=development`), para apuntar al endpoint web de Garage; se corrige el comentario de `.env.example`. Una prueba de la api comprueba que, sin la excepción, el origen coincide con `mediaOrigin(APP_URL)`.
- **Cabeceras en `media.{$DOMAIN}` de Caddy (R5) [Propuesto]:** `Content-Security-Policy "default-src 'none'; sandbox"`, `Cross-Origin-Resource-Policy same-site`, `Cache-Control "public, max-age=31536000, immutable"`, además del `X-Content-Type-Options nosniff` que ya tiene. Así un archivo servido por error como HTML no ejecuta nada, y las fotos solo se incrustan desde el mismo sitio. **[Sin verificar; T2.5b]** que `localhost` y `media.localhost` cuenten como el mismo sitio en el stack local.
- **[Sin verificar; T2.5a]** que el endpoint web de Garage devuelva el `Content-Type` guardado. El `Cache-Control` lo fija Caddy de todas formas (todas las claves son inmutables).
- **[Sin verificar]** `*.localhost` en Safari para la URL de desarrollo.

---

## 11. Auditoría [Por aprobar D22]

Entidades nuevas en `AUDIT_ENTITIES`: `category`, `catalog_item`, `store_price`. La tabla acepta las acciones nuevas y las listas de texto **[Verificado dba]**.

| Acción                                                             | Entidad                            | `store_id` | `before` / `after`                               |
| ------------------------------------------------------------------ | ---------------------------------- | ---------- | ------------------------------------------------ |
| `category.created`                                                 | `category`                         | nulo       | after: name, active                              |
| `category.updated`, `category.deactivated`, `category.reactivated` | `category`                         | nulo       | campos cambiados                                 |
| `catalog_item.created`                                             | `catalog_item`                     | nulo       | after: todos los permitidos                      |
| `catalog_item.updated`                                             | `catalog_item`                     | nulo       | campos cambiados                                 |
| `catalog_item.price_changed`                                       | `catalog_item`                     | nulo       | campos cambiados (incluye price, taxRate o cost) |
| `catalog_item.deactivated`, `catalog_item.reactivated`             | `catalog_item`                     | nulo       | campos cambiados                                 |
| `catalog_item.photo_changed`                                       | `catalog_item`                     | nulo       | hasPhoto                                         |
| `store_price.set`                                                  | `store_price` (`entity_id` = ítem) | el local   | itemId, price                                    |
| `store_price.removed`                                              | `store_price`                      | el local   | before: itemId, price                            |

Una edición es **una** entrada: cambio de `active` → `deactivated`/`reactivated`; si no, cambio de `price`, `taxRate` o `cost` → `price_changed`; si no, `updated`.

```ts
category: ['name', 'active'],
catalog_item: ['kind', 'name', 'categoryId', 'price', 'taxRate', 'currency', 'active', 'sku',
  'unit', 'minStock', 'cost', 'tracksExpiry', 'durationMinutes', 'bufferBeforeMinutes',
  'bufferAfterMinutes', 'requiresDeposit', 'barcodes', 'hasPhoto'],
store_price: ['itemId', 'price'],
```

La clave de la foto no se guarda. Las entradas sin local (catálogo general, con el costo) solo las ve el dueño; las de precio por local, también los administradores de ese local **[Decidido en la fase 1]**.

---

## 12. Pantallas (T2.6)

| Ruta                                      | Contenido                                                                                                                                                                                                                                                                                           |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/catalogo`                               | Productos y servicios: búsqueda `q` (nombre, `sku` o código), filtros tipo, categoría (incluida «Sin categoría»), estado y **local** (cambia a la ruta del local para ver su precio), paginación. Fila: miniatura, nombre, categoría, precio que rige y su origen («catálogo» o «precio del local») |
| `/catalogo/nuevo?tipo=producto\|servicio` | Alta, con códigos en el mismo envío                                                                                                                                                                                                                                                                 |
| `/catalogo/$itemId`                       | Ficha: datos, códigos, precio de cada local al que llega la persona, foto (subir con vista previa, reemplazar, quitar)                                                                                                                                                                              |
| `/catalogo/categorias`                    | Categorías: crear, renombrar, desactivar y reactivar; una inactiva muestra cuántos ítems conserva                                                                                                                                                                                                   |

Reglas para quien implemente:

- **Guardas por prefijo.** `app-shell.tsx` busca la sección con `item.to === pathname` **[Verificado]**: hay que buscarla por prefijo (`pathname === to || pathname.startsWith(to + '/')`), con una prueba de vitest de que `/catalogo/categorias` y `/catalogo/<id>` aplican «Sin acceso» y «Módulo desactivado» igual que `/catalogo`.
- **Entrada «Catálogo»** en `lib/navigation.ts` con `catalog.view`, sin módulo. Sin locales, la web sigue llevando al dueño a `/ajustes` (D11).
- **`lib/api.ts`** hoy solo envía JSON y corta a los 20 s **[Verificado]**: agregar un cuerpo binario (`Blob` con su tipo) y un plazo por solicitud (60 s para la foto), sin cambiar el resto.
- **Conflictos de revisión:** **no** copiar `key={business.revision}` de `BusinessForm` (`ajustes.tsx`), que vuelve a montar el formulario y borra lo escrito. Ante `ITEM_CHANGED`, conservar lo escrito, avisar y ofrecer recargar.
- Botones de escritura según `canManageCatalog`, `can(…, 'catalog.store_price.manage')` y, con un cajero activo, ocultos (D4); `readOnly` con el negocio suspendido. No se comparan nombres de rol **[Decidido, `AGENTS.md`]**.
- Códigos: el lector actúa como teclado (ráfaga terminada en Enter, D16); el error de un código señala su posición (`barcodes.<índice>` o `details.index`) y, si es de otro producto, enlaza a él.
- Foto: `accept="image/jpeg,image/png,image/webp"`, vista previa con `URL.createObjectURL` (exige `blob:` en `img-src`, D20, en `csp.ts` y `csp.spec.ts`), envío del `File` como cuerpo. **[Sin verificar]** que Safari en iPhone convierta HEIC a JPEG; si no, `INVALID_IMAGE` `format` lo explica.
- Montos con `formatClp`; neto e IVA de referencia con `splitTax`; stock mínimo con `parseQuantity`/`formatQuantity`; aviso previo de nombre repetido con `isNameTaken` (decide la api). Orden de la lista según D10.
- **No** borrar `PRODUCTS` de `lib/demo`: lo usan caja, inventario e inicio **[Verificado]** y lo reemplazan las fases 3 y 4.

---

## 13. Plan por tareas y casos de prueba

### 13.1 Cambios propuestos a `phase-2.md` (no editados aquí)

1. **Antes de T2.1:** las ramas de «Antes de la fase 2», si se aprueban.
2. **T2.1:** sale `parseScaleBarcode()` (D8). Entran `normalizeBarcode`, `splitDocumentTax`, `effectivePrice`, `parseQuantity`/`formatQuantity`, `hasVisibleText`, `canManageCatalog`, `mediaOrigin` (movida desde la web), `NAME_KEY_UNICODE_VERSION` y los contratos de la sección 7.
3. **T2.2:** migraciones 0012–0015 tal como las probó dba.
4. **T2.5 se divide:** **T2.5a** (dependencias, llave y variables de Garage, cliente S3, Garage en Testcontainers, `encodePhoto`, `mem_limit`, sharp en `amd64`/`arm64`), que **no depende de las tablas** y va en la ola 2; y **T2.5b** (cuerpo binario, rutas de foto, límite `photos`, cabeceras de `media.`, origen único, arnés), después de T2.3 y T2.5a.
5. **T2.6** depende además de T2.5b para la foto (puede avanzar por partes).
6. **`later.md`:** `names:rekey` (antes de actualizar Node si cambia Unicode) y barrido de fotos huérfanas.
7. Olas: 1) T2.0 y las ramas `fix/` aprobadas; 2) T2.1, T2.2 y T2.5a; 3) T2.3; 4) T2.4 y T2.5b; 5) T2.6; 6) T2.7.

### 13.2 Detalle

| Tarea     | Archivos principales                                                                                                                                                                                                         | Casos de prueba (además de los criterios comunes de `README.md`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Verificación                                                                                  |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| **T2.1**  | `packages/utils/src/{barcode,tax,price,quantity,media}.ts`, `text.ts`, `name.ts`, `permissions.ts`; `packages/types/src/{catalog,errors,audit,index}.ts`; `apps/web/app/lib/csp.ts` (importa `mediaOrigin`)                  | Códigos: casos de 6.2. `splitTax`: casos de 6.3, error con decimales, `NaN` y enteros no seguros. `splitDocumentTax`: separación única distinta de la suma por línea. `effectivePrice`: con y sin precio de local, servicio a cotizar. `parseQuantity`: `'1,5'` kg → 1500, `'1,2345'` kg → `null`, `'2,5'` unit → `null`, negativos y vacío; ida y vuelta con `formatQuantity`. `hasVisibleText`: `'⠀'` (U+2800), solo uso privado, `'̃'` suelto → falso; `'Ñ'`, `'7'`, `'#'` → verdadero. `canManageCatalog`: dueño y administrador con todos los locales sí; limitado, cajero y bodega no. `can()` de las cuatro acciones. Versión de Unicode fijada. `mediaOrigin` igual que antes en `csp.spec.ts`. Cobertura 100 %                                                                                                                                                                                                                                                                                                                                                                                     | `pnpm --filter @app/utils test`, `check:cjs`, `pnpm typecheck`, `pnpm --filter @app/web test` |
| **T2.2**  | Migraciones 0012–0015, `access-tables.int-spec.ts`, `business-api.ts` (`snapshot`)                                                                                                                                           | Repetir como pruebas permanentes lo que dba probó: sin contexto 0 filas; con A nada de B se lee, cambia ni inserta; **R1**: código, precio o ítem de A apuntando a filas de B → falla por la clave compuesta; `CHECK` (producto sin precio o unidad, servicio con `sku`, `tax_rate` 7, `currency` USD, código de 12 dígitos, `photo_key` de **otro** negocio); `NULLS NOT DISTINCT` (dos sin categoría iguales fallan; con y sin categoría, o producto y servicio iguales, pasan); `erp_app` no actualiza `kind` ni `currency` ni borra ítems o categorías; `erp_platform` no toca ninguna; `verify-database.sql` limpio. Además: `isUniqueViolation` recibe los nombres de 3.3 desde `pg` (dba no lo probó)                                                                                                                                                                                                                                                                                                                                                                                               | `pnpm test:int`                                                                               |
| **T2.3**  | `modules/catalog/` (controlador, servicio, repositorios, DTO, cursor), `services.ts`, `business-route-cases.ts` (`categoryId` e `itemId` en `Ids` y `FOREIGN_PARAMS`)                                                        | Permisos: cajero, bodega, recepción y profesional → 403 al escribir; administrador limitado → 403 `FORBIDDEN_ROLE`; **D4**: dueño con cajero activo → 403 `ACCOUNT_REQUIRED`, y sí puede leer; **R9**: `cost` ausente (la propiedad no existe) para cajero y presente para bodega; campo desconocido en el cuerpo → 400. Duplicados: `'Pan Amasado'` vs `' pan  amasado '` vs `'Pán amasado'` → 409; `'Peña'` vs `'Pena'` → ambos; mismo nombre en otra categoría → se crea. `SKU_TAKEN` con `itemId`. Revisión vieja → `ITEM_CHANGED`; sin cambios → misma revisión y sin auditoría. Servicio a cotizar → 201; producto sin precio → 400. Categoría ajena en el cuerpo → `CATEGORY_NOT_FOUND` (`foreignInBody`); inactiva → `CATEGORY_INACTIVE`; desactivarla deja sus ítems. **R12**: `q` con `%`, `_` y `\` busca esos caracteres literalmente; `q` de 101 → 400; `limit` 101 → 400. Paginación sin saltos con nombres iguales en distintas categorías; `categoryId=none`; `barcode` exacto. Auditoría según 11. Carreras de 9.6. Negocio suspendido → 403 al escribir. Medición con 20 000 ítems (9.3) | `pnpm test`, `pnpm test:int`                                                                  |
| **T2.4**  | `modules/catalog/` (códigos, precios por local, listado del local, búsqueda), arnés con consulta en `IsolationCase`                                                                                                          | Alta con 3 códigos y uno ajeno → 409 `BARCODE_TAKEN` con `index` e `itemId` y **ningún** producto ni código creado; **R11**: UPC-A y su EAN-13 en la misma lista → 400, y el UPC-A de un EAN-13 ya guardado → 409; quitar un código lo libera; servicio con `barcodes` → 400; carrera del mismo código → uno solo. **R2**: el precio por local solo existe en rutas con `:storeId`; administrador de su local → 200; local ajeno → 404 `STORE_NOT_FOUND`; inactivo → 409 `STORE_INACTIVE`; con cajero activo → 403 `ACCOUNT_REQUIRED`; quitarlo → `priceSource: 'catalog'`; mismo precio → sin auditoría; precio por local no sube la revisión del ítem. Listado del local con `effectivePrice`. Búsqueda por código: 12 y 13 dígitos dan lo mismo; inválido, inexistente o de otro negocio → 404; inactivo → 200 con `active: false`; el mismo código en ambos negocios devuelve el propio                                                                                                                                                                                                                | `pnpm test:int`                                                                               |
| **T2.5a** | `apps/api/src/infra/storage/` (cliente S3, `encodePhoto`, semáforo), `env.validation.ts`, `compose.yaml` (variables y `mem_limit`), `.env.example`, `infra/scripts/garage-init.sh` (segunda llave), `test/support/images.ts` | **R3**: JPEG con GPS y orientación 6 → sin EXIF y girada; PNG con transparencia; WebP animado → un cuadro; GIF, SVG renombrado, HTML y PDF → `format` sin llamar a sharp (espía); JPEG truncado → `unreadable`; PNG de 10 000 × 5 000 → `too_many_pixels`; tamaños ≤ 256 y ≤ 1024; plazo vencido → `unreadable`. **R7**: tres a la vez → la tercera espera. **R15**: un error de S3 o de sharp no deja su mensaje en el log. **R6**: con la llave de la api, escribir en el bucket privado → acceso denegado. Con Garage real: subir, leer por el endpoint web, borrar. Sin las variables `S3_*` la api no arranca y nombra la variable. sharp carga en `amd64` y `arm64`                                                                                                                                                                                                                                                                                                                                                                                                                                  | `pnpm test`, `pnpm test:int`, `docker buildx build --platform linux/amd64,linux/arm64`        |
| **T2.5b** | `http/routes.ts` y `csrf.ts` (`body: 'image'`), `rate-limit.ts` (`photos`), rutas de foto, `infra/caddy/Caddyfile` (cabeceras de `media.`), origen único (10.4), arnés con cuerpo binario                                    | **R4**: sin sesión, de otro negocio o sin rol → la respuesta llega sin leer el cuerpo (se envía un cuerpo que nunca termina y la respuesta igual llega); sin `Content-Length` → 400; `Content-Length` de 9 MB → 413 sin leer; `text/plain` o `multipart/form-data` → 415; `Origin` ajeno → 403. HTML con `image/jpeg` → `INVALID_IMAGE`. Foto válida → URLs que responden por `media.`; reemplazar → objetos anteriores borrados; quitar → objetos borrados; fallo de la base tras subir → objetos nuevos borrados; Garage caído → 503 sin cambios; dos subidas a la vez → una foto y sin objetos sobrantes; desactivar el ítem conserva la foto (D19); la clave no contiene el nombre del archivo ni el id del ítem (**R8**); la foto no sube la revisión. **R7**: límite por persona y por negocio → 429. **R5**: cabeceras CSP, CORP y `Cache-Control` en `media.`. **R14**: el origen de las URLs coincide con `mediaOrigin(APP_URL)`                                                                                                                                                                  | `pnpm test:int`, `pnpm smoke`                                                                 |
| **T2.6**  | `apps/web/app/routes/_app/catalogo*.tsx`, `components/layout/app-shell.tsx`, `lib/navigation.ts`, `lib/api.ts`, `lib/csp.ts`, `lib/validation.ts`                                                                            | vitest: guardas por prefijo (12); esquemas zod que reflejan los DTO (precio entero, cantidades, códigos con `isValidBarcode`); `lib/api.ts` envía un `Blob` con su tipo y respeta el plazo; CSP con `blob:` en `img-src`; botones según permisos y cajero activo. Prueba manual: 360 px, teclado, lector simulado, foto con vista previa, conflicto de revisión sin perder lo escrito, negocio suspendido en solo lectura                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | `pnpm --filter @app/web test`, `pnpm --filter @app/web build`                                 |
| **T2.7**  | Playwright, `smoke.sh`                                                                                                                                                                                                       | Playwright: crear un producto con código y foto, buscarlo por código, fijar un precio de local. Humo **solo local** (no en el VPS): subir una imagen por la api y leerla por `media.` con su `Content-Type` y las cabeceras de R5. Revisión de código y auditoría de seguridad con foco en la subida. Anotar que Garage no tiene respaldo                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | `pnpm test:web`, `pnpm smoke`                                                                 |

Casos de aislamiento nuevos (`business-route-cases.ts`): las 13 rutas de la sección 8; `FOREIGN_PARAMS` con `categoryId` → `CATEGORY_NOT_FOUND` e `itemId` → `ITEM_NOT_FOUND`; `foreignInBody` en alta y edición de ítems (categoría ajena); `IsolationCase` admite consulta (`lookup`) y cuerpo binario (foto); el mundo de prueba crea en cada negocio una categoría y un producto con el **mismo** código.

---

## 14. Riesgos

| Riesgo                                                              | Mitigación                                                                                                                                                                                                                                |
| ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Recodificar fotos consume CPU y memoria de la api                   | 8 MB, 40 MP, 10 s, dos a la vez, límites por persona y negocio, `mem_limit`; la salud no depende de Garage                                                                                                                                |
| Una falla explotable en un decodificador de imágenes                | Firma de bytes antes de sharp, `failOn: 'warning'`, contenedor sin capacidades y de solo lectura **[Verificado en `compose.yaml`]**, llave de Garage solo del bucket público (R6), auditoría de dependencias en CI («Antes de la fase 2») |
| Contenido activo servido desde `media.`                             | Solo se escribe WebP recodificado; Caddy agrega `CSP: default-src 'none'; sandbox` y `nosniff`                                                                                                                                            |
| Objetos huérfanos en el bucket público                              | Claves aleatorias sin datos del ítem; barrido en `later.md`                                                                                                                                                                               |
| Fotos sin respaldo                                                  | En `later.md`; bloquea el primer despliegue con usuarios reales                                                                                                                                                                           |
| Búsqueda sin índice de texto                                        | Dos consultas ya empeoran (9.3); T2.3 vuelve a medir; `pg_trgm` como decisión aparte                                                                                                                                                      |
| `name_key` cambia con una actualización de Node                     | Versión de Unicode fijada en una prueba; `names:rekey` en `later.md`                                                                                                                                                                      |
| Códigos `2…` de hoy se leerán como balanza mañana                   | D8: listarlos al configurar el formato                                                                                                                                                                                                    |
| Bloqueo del negocio en cada escritura; bloqueos por columnas únicas | Bien para el catálogo; T3.0 y T4.0 lo revisan (3.6, 0.4 punto 6)                                                                                                                                                                          |
| Orden con ñ                                                         | D10                                                                                                                                                                                                                                       |

---

## 15. Requisitos de seguridad: dónde se cumplen

| Req.                                                                                                              | Dónde         | Prueba (tarea)    |
| ----------------------------------------------------------------------------------------------------------------- | ------------- | ----------------- |
| R1 Claves foráneas compuestas                                                                                     | 3.1–3.5       | T2.2              |
| R2 Precio por local solo con `:storeId` y `store: true`                                                           | 5.2, 8        | T2.4              |
| R3 Firma de bytes, 40 MP, `pages: 1`, plazo, `failOn`, WebP sin metadatos                                         | 10.2          | T2.5a             |
| R4 Autorizar antes de leer, `Content-Length`, 8 MB, 415                                                           | 10.3          | T2.5b             |
| R5 CSP `sandbox`, CORP y `Cache-Control` en `media.`                                                              | 10.4          | T2.5b, T2.7       |
| R6 Llave de Garage de la api solo para el bucket público; `S3_*` solo en la api                                   | 10.1          | T2.5a             |
| R7 Límite por persona y negocio, semáforo, `sharp.cache(false)`, `mem_limit`                                      | 8, 10.1, 10.2 | T2.5a, T2.5b      |
| R8 Claves sin datos del archivo; subir → actualizar → borrar en fallo; reemplazadas y de ítems desactivados (D19) | 10.3          | T2.5b             |
| R9 `cost` omitido sin permiso; `forbidNonWhitelisted`                                                             | 5.2, 7.2      | T2.3              |
| R10 Escrituras con `account: true`                                                                                | D4, 8         | T2.3, T2.4, T2.5b |
| R11 UPC-A normalizado antes del `UNIQUE`                                                                          | 3.4, 6.2      | T2.1, T2.4        |
| R12 Comodines sin efecto, `q` ≤ 100, página ≤ 100                                                                 | 9.3           | T2.3              |
| R14 Una sola fuente para la CSP y las URLs de fotos                                                               | 6.5, 10.4     | T2.1, T2.5b       |
| R15 Errores de S3 y sharp envueltos; en el log solo clase y código                                                | 10.2          | T2.5a             |

---

## 16. Qué se verificó y qué no

**Verificado por dba** (PostgreSQL 18.7 desechable, roles reales, migraciones 0001–0015 corregidas, 118 de 118 resultados esperados; el contenedor y su volumen se eliminaron): RLS sin contexto y entre negocios; claves compuestas contra filas de otro negocio; `MATCH SIMPLE` con categoría nula; `UNIQUE NULLS NOT DISTINCT`; todos los `CHECK`, incluido `photo_key` de otro negocio; permisos por columna de `erp_app`; `erp_platform` sin acceso; las cuatro pruebas de RLS de `CLAUDE.md` y `verify-database.sql` sin cambios (con controles negativos); acciones y entidades nuevas en `audit_log`; el error 25P02 tras un 23505 y la alternativa `ON CONFLICT DO NOTHING`; `RETURNING old.photo_key` con permisos por columna; `name_key` largo en los índices; orden con ñ (`es-CL-x-icu` en expresión) y el efecto del índice nuevo en las consultas medidas.

**Verificado por mí** (lectura del código y del repositorio, salvo donde se indica):

- Existen y se comportan como se describe: `BusinessAccessService.write`, `resolveCashier` (con cajero activo, solo el local del dispositivo), el orden de `guardsFor` (controles antes de leer el cuerpo), `assertJsonContent`, `isUniqueViolation`, `AuditService.record`, `parseBody` con `forbidNonWhitelisted`, `can`/`isAction`, `nameKey`, `CursorQuery`/`Page`, el arnés de aislamiento.
- Solo existe la extensión `btree_gist`; Garage, sus buckets, `media.` y el humo de S3 existen; la api no recibe ninguna variable `S3_*`; `images.ts` no tiene Garage; `garage-init.sh` crea una sola llave con acceso a ambos buckets.
- La CSP deriva `media.<host>` de `VITE_APP_URL`, solo en producción, y `.env.example` define otro origen para `MEDIA_PUBLIC_URL`.
- `app-shell.tsx` compara la ruta exacta; `lib/api.ts` envía solo JSON y corta a 20 s; `BusinessForm` se monta con `key={business.revision}`; `PRODUCTS` lo usan caja, inventario e inicio; sin locales, la web lleva a `/ajustes`.
- `node:24.22.3-alpine`: Unicode 17.0, ICU 78.3; Node 25.9.0 del equipo: Unicode 17.0, ICU 78.2 (`docker run` y `node -e`).
- sharp 0.35.6 sin script de instalación, con paquetes `linuxmusl` `x64` y `arm64` ([registro de npm](https://registry.npmjs.org/sharp/latest)); opciones `failOn`, `limitInputPixels` (por defecto 268 402 689), `autoOrient` y `pages` ([documentación de sharp](https://sharp.pixelplumbing.com/api-constructor)).

**Sin verificar** (cada tarea lo comprueba):

- Jest y el nombre de la restricción en `error.constraint` desde `pg` (dba no los probó; T2.2).
- `ORDER BY` con `es-CL-x-icu` como intercalación de columna o índice y con el cursor (solo si se elige la alternativa de D10).
- sharp en la imagen Alpine con `pnpm deploy`, en `amd64` y `arm64`; salida sin EXIF; `.timeout()` cortando una imagen lenta (T2.5a).
- Sumas de verificación del SDK v3 contra Garage v2.4.1; `Content-Type` servido por el endpoint web; permisos de una llave limitada a un bucket (T2.5a).
- `express.raw` rechazando por `Content-Length` sin leer; cuerpo binario por el proxy de Nitro; `localhost` y `media.localhost` como mismo sitio para CORP (T2.5b).
- El valor de `mem_limit` (T2.5a).
- HEIC desde Safari en iPhone; `*.localhost` en Safari (T2.6).
- Regla de redondeo del SII para el neto de una boleta.
- Rendimiento de la búsqueda con 20 000 ítems a través de la api (T2.3).
