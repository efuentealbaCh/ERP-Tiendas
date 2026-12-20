# Diseño de la fase 2: catálogo

**Tarea:** T2.0. **Estado:** **aprobado el 2026-12-11** por el dueño del producto, con las decisiones D1 a D22 de la sección 0 (cinco de ellas con la alternativa o un cambio: D2, D4, D10, D16 y D21; D14 cerrada ese mismo día tras la investigación). **Fecha del borrador:** 2026-12-01. **Revisado por:** dba (SQL probado en PostgreSQL 18.7 desechable), seguridad y ux. Lo agregado el 2026-12-11 para aplicar las decisiones lleva la marca **[Nuevo]** y no lo revisaron dba ni seguridad.

Fuentes: `CLAUDE.md` (Catalog, Domain rules, Tenancy, RLS, Roles, Audit log, File storage), `docs/PRODUCT.md` («Fases 2 y 3»), `docs/tasks/README.md`, `docs/tasks/phase-2.md`, `docs/design/phase-1.md` y el código de la fase 1: `apps/api/src` (`http/routes.ts`, `http/csrf.ts`, `http/rate-limit.ts`, `modules/businesses/business-access.service.ts`, `modules/stores/*`, `modules/audit/*`), las migraciones 0001 a 0011, `infra/scripts/sql/verify-database.sql`, `apps/api/test/support/*`, `packages/types/src/*`, `packages/utils/src/*`, `compose.yaml`, `infra/caddy/Caddyfile`, `infra/garage/garage.toml`, `infra/scripts/garage-init.sh`, `apps/web/app/lib/{api,csp,navigation}.ts`, `apps/web/app/components/layout/app-shell.tsx` y `apps/web/app/routes/_app/ajustes.tsx`.

A diferencia de T1.0, este diseño **no escribe** los contratos en `packages/types`: van aquí y los crea T2.1 (sección 7).

Marcas:

- **[Decidido]**: ya está en `CLAUDE.md`, `PRODUCT.md`, `phase-2.md` o en el diseño aprobado de la fase 1.
- **[Propuesto]**: lo propuso el borrador y quedó aprobado con el documento el 2026-12-11.
- **[Dn]**: lo fija la decisión Dn de la sección 0, ya aprobada.
- **[Nuevo]**: agregado el 2026-12-11 al registrar la aprobación, para aplicar una decisión (D4, D10, D16, D17, D21, D22). Es diseño, no código probado; las preguntas que deja están en 0.4.
- **[Verificado dba]**: probado por dba en un PostgreSQL 18.7 desechable, con los roles reales y las migraciones 0001–0015 corregidas (118 de 118 resultados esperados, con transcripción). dba **no** probó Jest ni el campo `error.constraint` que entrega `pg`.
- **[Verificado]**: comprobado contra el código, el registro de npm, la documentación citada o un contenedor (sección 16).
- **[Sin verificar]**: la tarea indicada debe comprobarlo.
- **[No existe]**: pieza que el diseño usa y que todavía no está en el código.

---

## 0. Decisiones aprobadas (2026-12-11)

El dueño del producto aprobó D1 a D22 el 2026-12-11. Donde eligió la alternativa o cambió la propuesta, la decisión va en **negrita**. Las explicaciones están en 0.3 y las preguntas que quedan, en 0.4.

### 0.1 Producto

| #   | Tema                                       | Decisión                                                                                                                                                                                                | Efecto en el diseño                                                                                                                                                                                            |
| --- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Impuestos adicionales (decisión abierta 3) | Solo IVA 19 % o exento. Sin ILA ni impuesto a bebidas azucaradas por ahora                                                                                                                              | `tax_rate IN (0, 19)`. Se decide antes de vender a botillerías (T4.0); agregarlo después es una columna                                                                                                        |
| D2  | Venta restringida (decisión abierta 4)     | **Alternativa: crear ya `restricted_sale`, sin uso todavía**                                                                                                                                            | `catalog_items.restricted_sale boolean NOT NULL DEFAULT false` (3.3). No viaja en los DTO, no está en la pantalla y `erp_app` no la puede cambiar hasta que T4.0 la use. Las reglas (horarios) siguen abiertas |
| D3  | Quién crea y edita                         | Dueño y administrador **con todos los locales**. Un administrador limitado solo cambia los precios de **sus** locales. El dueño ve y edita todos los locales                                            | `canManageCatalog` (5.2)                                                                                                                                                                                       |
| D4  | Catálogo desde la caja con un PIN (R10)    | **Alternativa: sí, según los roles del cajero activo** y su límite al local del dispositivo. Gestionar el negocio, el equipo, los locales y los módulos **sigue exigiendo la cuenta**                   | Las rutas del catálogo que escriben no llevan `account: true` y son excepciones deliberadas en `account-routes.spec.ts`. R10 pasa a riesgo aceptado. Ver 0.3, 5.2, 8 y 11                                      |
| D5  | Quién ve y el costo                        | Todos ven el catálogo; el costo, solo dueño, administrador y bodega; bodega no edita                                                                                                                    | `catalog.cost.view` (5.1)                                                                                                                                                                                      |
| D6  | Costo a mano                               | Opcional, **neto**, por unidad de venta y digitado; desde la fase 5 lo recalculan las compras                                                                                                           | `cost` (3.3)                                                                                                                                                                                                   |
| D7  | Nombre de un servicio                      | Único por categoría y por tipo, como los productos                                                                                                                                                      | `catalog_items_name_key` (3.3)                                                                                                                                                                                 |
| D8  | Balanza                                    | **Sin códigos de balanza.** La persona digita a mano el peso o la cantidad que lleva el cliente, en la unidad del producto (kg, l o unidad). El uso en la venta es de la fase 4; el stock, de la fase 3 | No hay `parseScaleBarcode()` ni `scaleBarcodeFormat`. Un EAN-13 que empieza con `2` es un código normal. `parseQuantity`/`formatQuantity` (6.4) son las que usará la caja                                      |
| D9  | Carga desde Excel o CSV                    | No por ahora                                                                                                                                                                                            | —                                                                                                                                                                                                              |
| D10 | Orden alfabético con ñ                     | **Alternativa: la ñ va en su lugar** («nube», «ñandú», «oca»), porque es comercio chileno                                                                                                               | Columna `sort_key` con intercalación `"C"`, índices y cursor sobre ella (3.1, 9.3) **[Nuevo]**                                                                                                                 |
| D11 | Catálogo antes del primer local            | La api lo permite; la web sigue llevando al dueño a `/ajustes` mientras no haya locales                                                                                                                 | Sin cambios en la api                                                                                                                                                                                          |

### 0.2 Técnicas

| #   | Tema                              | Decisión                                                                                                                                                                                                                 | Efecto en el diseño                                                                                                                         |
| --- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| D12 | Categorías                        | Un nivel, opcionales, compartidas por productos y servicios, ordenadas por nombre (con la regla de D10)                                                                                                                  | 3.2                                                                                                                                         |
| D13 | Baja                              | Ítems y categorías solo se desactivan y conservan su nombre. Una categoría inactiva no recibe ítems nuevos; los que tiene siguen en ella                                                                                 | 9.2                                                                                                                                         |
| D14 | Códigos de barras                 | **Aprobada con ampliación:** EAN-8, UPC-A y EAN-13 con dígito verificador, **más UPC-E** (se expande a UPC-A y se guarda como EAN-13). Al escanear en la caja también se busca por `sku` exacto (códigos propios no GS1) | `normalizeBarcode` (6.2) y búsqueda (T2.4). `item_barcodes_code_check` no cambia (8 o 13 dígitos). Ver 0.3                                  |
| D15 | Tipo y unidad                     | El tipo no cambia. La unidad se puede cambiar hasta el primer movimiento de stock (lo bloquea T3.1)                                                                                                                      | Sin `UPDATE` de `kind`                                                                                                                      |
| D16 | Lectura de códigos                | **Cambio: tres formas**: digitar, lector (actúa como teclado) y **cámara del teléfono**, con un área de lectura amplia para que detecte bien                                                                             | Cámara en T2.6 (12.1) **[Nuevo]**. Librería aprobada: `barcode-detector`                                                                    |
| D17 | Fotos por ítem                    | **Una como máximo.** Sin foto se muestra una **imagen por defecto**: el espacio nunca se ve vacío                                                                                                                        | Imagen por defecto en la web (12) **[Nuevo]**                                                                                               |
| D18 | Cómo llega la foto                | Cuerpo binario JPEG, PNG o WebP. Ampliar los formatos queda para después                                                                                                                                                 | 10.3. La sección 6.4 de la fase 1 pasa a decir «JSON, salvo las rutas declaradas como imagen»                                               |
| D19 | Fotos reemplazadas o de inactivos | Al reemplazar o quitar y guardar, la anterior se borra. Si el ítem se desactiva, la foto no se borra y queda deshabilitada con él                                                                                        | 10.3                                                                                                                                        |
| D20 | Vista previa de la foto           | Pequeña, para ver el resultado; `blob:` en `img-src`                                                                                                                                                                     | 12                                                                                                                                          |
| D21 | Logo del negocio                  | **Cambio: en la fase 2**, desde Ajustes, reutilizando el proceso de las fotos                                                                                                                                            | `businesses.logo_key`, rutas solo con la cuenta, auditoría y pantalla en Ajustes, en una tarea propia (T2.8). Ver 3.8, 8 y 10.5 **[Nuevo]** |
| D22 | Qué se audita                     | Todo cambio de categorías, ítems, códigos, fotos y precios por local. **Además:** guardar el historial de precios de forma que la exportación a contabilidad de la fase 7 sea posible                                    | Tabla `price_history`, solo de inserción (3.6) **[Nuevo]**. El requisito queda en `docs/tasks/phase-7.md`                                   |

### 0.3 Explicaciones

**D4 (catálogo con un PIN).** Con la regla D5 de la fase 1, quien entra con su PIN usa solo los roles del cajero y queda limitado al local del dispositivo, también si es dueño (`resolveCashier` devuelve `storeIds: [storeId]`) **[Verificado]**. D4 no cambia esa regla ni la de la cuenta para gestionar el negocio (2026-12-03, ampliada a la lectura del equipo, las invitaciones y la auditoría el 2026-12-09). Cómo queda:

- Las ocho rutas del catálogo que escriben (8) se declaran **sin** `account: true`. `account-routes.spec.ts` las lista una por una junto a «cambiar de cajero» como las únicas escrituras abiertas a un cajero activo, así que una ruta nueva sigue cerrada por defecto. Las acciones `catalog.manage` y `catalog.store_price.manage` no entran en `changeNeedsAccount()`.
- **Catálogo general** (categorías, ítems, códigos, fotos): `canManageCatalog` mira los roles del cajero y el alcance **de su membresía**, no el local del dispositivo, porque el catálogo es del negocio y no de un local **[Nuevo, ver 0.4 punto 10]**. Un dueño con su PIN puede crear un producto desde la caja; un administrador limitado, no.
- **Precio por local**: solo el del local del dispositivo; otro local responde 404 `STORE_NOT_FOUND`, como cualquier ruta con `store: true`.
- **El logo (D21) sí exige la cuenta**: es gestión del negocio (`settings.manage`).
- **Riesgo aceptado (R10):** quien conozca el PIN de un dueño o administrador puede cambiar precios y productos desde la caja. Lo acotan el bloqueo del PIN tras 5 fallos, el local del dispositivo, los límites de uso y la auditoría, que registra **al cajero del PIN** (no a quien abrió la sesión del equipo) y el local del dispositivo (`acting_store_id`, 3.7).

**D10 (ñ).** `nameKey` conserva la ñ (U+00F1), que en orden de código queda después de la z: por eso «zapallo» salía antes que «ñoqui» **[Verificado dba]**. Solución **[Nuevo]**: una columna de orden calculada por la base,

```sql
sort_key text COLLATE "C"
  GENERATED ALWAYS AS (replace(name_key, 'ñ', E'n\x7F')) STORED
```

Con la intercalación `"C"` (orden de código), `n` seguida de U+007F queda después de toda `n` seguida de una letra y antes de la `o`: «n» < «nube» < «ñandú» < «oca». U+007F es un carácter de control que `cleanLine` quita (`\p{Cc}` en `text.ts`) **[Verificado]**, así que nunca aparece en un nombre, y `nameKey` ya quitó mayúsculas y tildes, así que el resto es orden alfabético. El listado, los índices y el cursor usan `(sort_key, id)`; la unicidad sigue en `name_key`.

- Por qué no la intercalación ICU `es-CL-x-icu`: un índice ICU debe reconstruirse cuando cambia la versión de ICU de PostgreSQL, y el cursor tendría que comparar con la misma intercalación. `"C"` no depende de ninguna biblioteca y da el mismo orden en cualquier versión.
- Límite aceptado: letras de otros alfabetos y símbolos quedan en orden de código.
- `STORED` es obligatorio: en PostgreSQL 18 una columna generada es virtual por defecto **[Verificado: [documentación](https://www.postgresql.org/docs/18/ddl-generated-columns.html)]**, y una virtual no se puede indexar **[Sin verificar; T2.2]**.
- **[Sin verificar; T2.2]** que el índice `(business_id, sort_key, id)` se use con la comparación del cursor `(sort_key, id) > ($1, $2)`, que el literal `E'n\x7F'` se acepte en la expresión y el orden de 9.3 con nombres reales. T2.3 vuelve a medir el rendimiento (9.3).

**D14 (cerrada el 2026-12-11).** La investigación concluyó que EAN-8, UPC-A y EAN-13 casi cubren lo que se vende en Chile; falta UPC-E (envases pequeños importados), que se agrega. Un UPC-E y un EAN-8 tienen 8 dígitos: uno válido de ambas formas se toma como UPC-E y se guarda expandido, así sus 8 dígitos y su UPC-A dan la misma forma y la clave única no admite el mismo código en dos productos (definido en T2.1 y corregido en la revisión de T2.7; la caja no sabe con qué simbología se leyó). Si el código no aparece, se busca como `sku` exacto. Quedan para después ITF-14, GS1-128, DataBar y QR/DataMatrix GS1. Las etiquetas de balanza siguen fuera (D8).

**D18 (foto binaria).** El diseño aprobado de la fase 1 (sección 6.4) exige cuerpos JSON como defensa contra CSRF, y `assertJsonContent` lo aplica a toda ruta que escribe **[Verificado]**. Los tipos `image/*` no son «simples» para CORS: otro sitio no puede enviarlos sin un preflight, así que se conserva la misma protección, además del control de `Origin`. `multipart/form-data` sí es «simple» (un formulario de otro sitio puede enviarlo) y exigiría otra dependencia. Procesar en los workers obligaría a guardar el original, un estado «procesando» y una limpieza, sin beneficio con fotos de 8 MB. Consecuencia: la sección 6.4 de la fase 1 pasa a decir «JSON, salvo las rutas declaradas como imagen».

**D22 (historial de precios).** Recomiendo una tabla propia (`price_history`, 3.6) y no leer la auditoría **[Nuevo, ver 0.4 punto 11]**:

| Opción                                                                      | A favor                                                                                                                                             | En contra                                                                                                                               |
| --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| **`price_history`**, solo de inserción, en la transacción del cambio        | Columnas enteras con fecha e índice por periodo; da el precio vigente en cualquier fecha sin leer `jsonb`; su retención se decide para contabilidad | Una tabla más (RLS, permisos, pruebas)                                                                                                  |
| Leer `audit_log` (`catalog_item.created`, `price_changed`, `store_price.*`) | Nada nuevo que construir                                                                                                                            | Ata la exportación al formato de la auditoría (campos permitidos, solo los que cambian) y a su retención, que es la decisión abierta 11 |

Es el mismo criterio de `CLAUDE.md` para los libros: «Ledgers keep their own author; the audit log does not replace them». La auditoría se escribe igual (11).

### 0.4 Contradicciones, vacíos y preguntas

1. **`name_key` y la versión de Node.** T1.1 decía «al cambiar la versión **mayor** de Node». Lo que importa es la versión de **Unicode/ICU**, y Node la cambia también en versiones menores: `node:24.22.3-alpine` trae Unicode 17.0 e ICU 78.3, y el Node 25.9.0 de este equipo, Unicode 17.0 e ICU 78.2 **[Verificado]**. Ver 6.1. `sort_key` se recalcula sola desde `name_key`.
2. **Márgenes de un servicio.** `CLAUDE.md` decía `bufferMinutes`; se usan dos columnas (antes y después). `CLAUDE.md` ya lo dice.
3. **Precio a granel.** Precio y costo **por unidad de venta** (1 unidad, 1 kg o 1 l); `min_stock` en la unidad base. Con D8, la cantidad de la venta se digita en la unidad del producto y se guarda en la unidad base.
4. **`sku`.** Único por negocio (409 `SKU_TAKEN`), en mayúsculas.
5. **`parseScaleBarcode()`** salió de la fase con D8; `CLAUDE.md` ya no la menciona.
6. **Escrituras en fila.** `BusinessAccessService.write` bloquea la fila del negocio en **toda** escritura **[Verificado]**. Sirve para el catálogo (9.6), pero en la fase 4 pondría en fila todas las ventas del negocio: lo debe revisar T4.0. `price_history` no cambia esto.
7. **Variables de Garage.** La api recibe una llave propia **solo para el bucket público** (R6, 10.1); `CLAUDE.md` ya lista esas variables.
8. **Origen de las fotos.** `.env.example` define `MEDIA_PUBLIC_URL=http://erp-media.web.garage.localhost:3902` y la CSP de la web deriva otro origen (`media.<host de VITE_APP_URL>`) **[Verificado]**. Se resuelve con una sola fuente (R14, 10.4).
9. **La web compara la ruta exacta.** `app-shell.tsx` busca la sección con `item.to === pathname` **[Verificado]**: en `/catalogo/$itemId` no encontraría la sección ni aplicaría sus guardas (12).
10. **D3 con D4 (confirmado el 2026-12-11).** El catálogo general se cambia según el alcance de la membresía del cajero activo (dueño o administrador con todos los locales); con un PIN, los precios por local son solo los del local del dispositivo.
11. **Elementos [Nuevo] sin revisión de dba ni seguridad:** `sort_key` (D10), `price_history` (D22), `audit_log.acting_store_id` (D4), `businesses.logo_key` (D21) y la cabecera `Permissions-Policy` (D16). dba revisa el SQL en T2.2 y seguridad en T2.7. La tabla `price_history` se **confirmó** el 2026-12-11.
12. **Documentos fuera de este cambio.** La sección 6.4 del diseño de la fase 1 (D18) y `docs/tasks/phase-4.md` (D8: cantidad digitada, sin códigos de balanza; D2: `restricted_sale` existe) no se editaron aquí; los actualiza quien tome T2.5b y T4.0.

---

## Antes de la fase 2 (correcciones de la fase 1)

Hechas e integradas en `eliacer-dev`; el PR a `develop` está pendiente. Cada una en su rama, con su prueba:

| Rama                              | Qué cambió                                                                                    | Estado                                                                                                       |
| --------------------------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `fix/account-required-management` | `account: true` en invitar, cambiar miembros, editar negocio, locales y módulos               | **Aprobada (2026-12-03) y hecha.** Con un cajero activo no se gestiona el equipo, los locales ni los ajustes |
| `fix/account-required-reads`      | Con un cajero activo, leer el equipo, las invitaciones y la auditoría también exige la cuenta | **Hecha (2026-12-09).** El catálogo se sigue leyendo con un cajero activo                                    |
| `fix/host-prefix-cookie`          | Cookie de acceso `__Host-erp_at`                                                              | **Aprobada (2026-12-03) y hecha.** Las sesiones abiertas se renuevan solas                                   |
| `fix/origin-before-rate-limit`    | `Origin` y tipo de contenido se comprueban **antes** de sumar al contador por IP              | **Aprobada (2026-12-03) y hecha.** Cambia el orden de la sección 6.6 de la fase 1                            |
| `chore/dependency-audit-ci`       | `pnpm audit:prod` en CI (ver `CONTRIBUTING.md`)                                               | **Aprobada (2026-12-03) y hecha.** Cubre `sharp` y `@aws-sdk/client-s3` de T2.5a y la librería de la cámara  |

---

## 1. Alcance

Entra: categorías; productos y servicios (crear, editar, desactivar, listar con búsqueda, filtros, paginación y orden con ñ); códigos de barras, digitados, con lector o con la cámara del teléfono (D16); precios propios por local; historial de precios (D22); búsqueda por código para la caja; una foto por ítem en el bucket público, con imagen por defecto (D17); el logo del negocio (D21); la columna `restricted_sale` sin uso (D2); reglas compartidas en `@app/utils`; pantallas del catálogo y del logo.

No entra: stock y movimientos (fase 3), venta, cantidad digitada y uso del código en la caja (fase 4), costo promedio por compras (fase 5), recursos que hacen cada servicio (fase 6), recetas de insumos (fase 8), exportación a contabilidad (fase 7), promociones, códigos de balanza (D8), impuestos adicionales (D1), reglas de venta restringida (D2), carga masiva (D9), varias fotos (D17) y otros formatos de imagen (D18).

---

## 2. Qué se reutiliza de la fase 1 y qué falta

| Pieza                                                                                           | Estado                                                    | Uso en la fase 2                                                                     |
| ----------------------------------------------------------------------------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `TenantDb.run`, `Tx`                                                                            | Existe                                                    | Lecturas                                                                             |
| `BusinessAccessService.write` (bloquea el negocio y repite los controles)                       | Existe                                                    | Toda escritura                                                                       |
| `RoutePolicy` `business` con `action`, `store`, `module`, `account`                             | Existe                                                    | Rutas (sección 8)                                                                    |
| `parseBody` con `whitelist` y `forbidNonWhitelisted` (también para la consulta)                 | Existe                                                    | DTO y filtros (R9)                                                                   |
| `isUniqueViolation(error, constraint)`                                                          | Existe                                                    | Nombres repetidos (no sirve para leer al dueño de un código: 9.1)                    |
| `AuditService.record`, `memberActor`, `AUDIT_ALLOWED_FIELDS`                                    | Existe                                                    | Sección 11                                                                           |
| `can`, `isAction`, `nameKey`, `isNameTaken`, `cleanLine`, `cleanText`                           | Existe                                                    | Permisos y nombres                                                                   |
| `CursorQuery`, `Page`, `PAGE_LIMIT_MAX = 100`; cursor de `audit-cursor.ts` como modelo          | Existe                                                    | Listado                                                                              |
| `RevisionConflictDetails`, `INVALID_REQUEST`                                                    | Existe                                                    | `*_CHANGED`, falta de `Content-Length`                                               |
| Arnés de aislamiento (`ISOLATION_CASES`, `FOREIGN_PARAMS`, `foreignInBody`, `snapshot`)         | Existe                                                    | Sección 13                                                                           |
| `verify-database.sql`: `erp_platform` sin nada fuera de su lista                                | Existe                                                    | Las tablas nuevas quedan cerradas a la plataforma sin cambiarlo **[Verificado dba]** |
| Buckets privado y público, acceso web solo al público, `media.<dominio>` en Caddy, humo de S3   | Existe (fase 0)                                           | Fotos                                                                                |
| CSP con `img-src https://media.<dominio>` (solo en producción)                                  | Existe                                                    | Fotos en la web                                                                      |
| Extensiones: solo `btree_gist` (no hay `pg_trgm` ni `unaccent`)                                 | Verificado                                                | Búsqueda sin trigramas (9.3)                                                         |
| Llave de Garage de la api, cliente S3 y variables en `apiEnvSchema` y `compose.yaml`            | **No existe**                                             | T2.5a                                                                                |
| `sharp`, `@aws-sdk/client-s3`                                                                   | **No existe** (dependencias nuevas, se aprueban en T2.5a) | T2.5a                                                                                |
| Cuerpo binario en una ruta (`Route.body: 'image'`)                                              | **No existe**                                             | T2.5b                                                                                |
| Límite `photos` en `LIMITS`                                                                     | **No existe**                                             | T2.5b                                                                                |
| Imagen de Garage en `apps/api/test/support/images.ts`                                           | **No existe**                                             | T2.5a                                                                                |
| Arnés con consulta (`?code=`) y con cuerpo binario                                              | **No existe**                                             | T2.4, T2.5b                                                                          |
| `lib/api.ts` con cuerpo binario y plazo propio (hoy solo JSON y 20 s)                           | **No existe**                                             | T2.6                                                                                 |
| Guardas de la web por prefijo de ruta (hoy ruta exacta)                                         | **No existe**                                             | T2.6                                                                                 |
| Cabecera `Permissions-Policy` (hoy no se envía; el navegador permite la cámara al mismo origen) | **No existe**                                             | T2.6 (D16)                                                                           |
| Columna del cajero activo en la auditoría (`acting_store_id`)                                   | **No existe**                                             | T2.2 y T2.3 (D4)                                                                     |
| `businesses.logo_key` y rutas del logo                                                          | **No existe**                                             | T2.2 y T2.8 (D21)                                                                    |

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
- **Nada se borra** salvo códigos de barras y precios por local (son asignaciones; su historia queda en la auditoría y, la de precios, en `price_history`).
- **Orden por nombre (D10) [Nuevo]:** toda tabla que se lista por nombre lleva `sort_key text COLLATE "C" GENERATED ALWAYS AS (replace(name_key, 'ñ', E'n\x7F')) STORED` y sus índices usan `sort_key` en lugar de `name_key` (explicación en 0.3). La api nunca la escribe; la lee para armar el cursor.

### 3.2 `categories` (0012)

| Columna                    | Tipo               | Restricciones                                        |
| -------------------------- | ------------------ | ---------------------------------------------------- |
| `id`                       | `uuid`             | PK, `DEFAULT uuidv7()`                               |
| `business_id`              | `uuid`             | `NOT NULL`, FK `businesses`                          |
| `name`                     | `text`             | `NOT NULL`, `categories_name_check`: 1 a 60          |
| `name_key`                 | `text`             | `NOT NULL`, `categories_name_key_check`: `<> ''`     |
| `sort_key`                 | `text COLLATE "C"` | generada `STORED` desde `name_key` (D10) **[Nuevo]** |
| `active`                   | `boolean`          | `NOT NULL DEFAULT true`                              |
| `revision`                 | `int`              | `NOT NULL DEFAULT 1`                                 |
| `created_at`, `updated_at` | `timestamptz`      | `NOT NULL DEFAULT now()`                             |

- `categories_business_id_id_key UNIQUE (business_id, id)`.
- `categories_business_id_name_key_key UNIQUE (business_id, name_key)` → 409 `CATEGORY_NAME_TAKEN` (D13).
- Índice `categories_business_sort_idx (business_id, sort_key, id)` para el listado ordenado **[Nuevo]**.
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
| `sort_key`                                      | `text COLLATE "C"`, generada `STORED` desde `name_key` (D10) **[Nuevo]**                             |                       |                       |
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
| `restricted_sale`                               | `boolean NOT NULL DEFAULT false`, sin uso hasta T4.0 (D2) **[Nuevo]**                                | `false`               | `false` (`CHECK`)     |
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
     AND tracks_expiry IS NULL AND restricted_sale = false)
)
```

(El `restricted_sale = false` del servicio es **[Nuevo]**, D2.)

Índices (dba los midió sobre `name_key`; con D10 pasan a `sort_key` **[Nuevo; T2.2 vuelve a medir]**):

- `catalog_items_business_sort_idx (business_id, sort_key, id)`: listado sin filtro de tipo (lo agregó dba).
- `catalog_items_business_kind_sort_idx (business_id, kind, sort_key, id)`.
- `catalog_items_business_category_sort_idx (business_id, category_id, sort_key, id)`.
- Un `name_key` de 360 caracteres de 4 bytes cabe en los índices **[Verificado dba]**; `sort_key` tiene el mismo largo en bytes o uno menos por cada ñ (U+00F1 ocupa 2 bytes; `n` y U+007F, 1 cada uno).

`erp_app`: `SELECT, INSERT, UPDATE (category_id, name, name_key, price, tax_rate, active, sku, unit, min_stock, cost, tracks_expiry, duration_minutes, buffer_before_minutes, buffer_after_minutes, requires_deposit, photo_key, revision, updated_at)`. **Sin** `UPDATE` de `kind` (D15), `currency`, `business_id` ni `restricted_sale` (D2: se concede cuando T4.0 la use; el `INSERT` no la envía y queda en `false`). `sort_key` es generada: nadie la escribe. Sin `DELETE`. `erp_platform`: nada **[Verificado dba, salvo `restricted_sale` y `sort_key`]**.

### 3.4 `item_barcodes` (0014)

| Columna       | Tipo          | Restricciones                                                                                                  |
| ------------- | ------------- | -------------------------------------------------------------------------------------------------------------- |
| `business_id` | `uuid`        | `NOT NULL`                                                                                                     |
| `code`        | `text`        | `NOT NULL`, `item_barcodes_code_check`: `code ~ '^[0-9]{8}([0-9]{5})?$'` (8 o 13 dígitos, ya normalizado: D14) |
| `item_id`     | `uuid`        | `NOT NULL`, `item_barcodes_item_fkey`: `(business_id, item_id)` → `catalog_items (business_id, id)`            |
| `created_at`  | `timestamptz` | `NOT NULL DEFAULT now()`                                                                                       |

- `item_barcodes_code_check` admite 8 o 13 dígitos: un UPC-E llega expandido a 13 (D14).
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

### 3.6 `price_history` (0016) [Nuevo, D22]

Libro de precios, solo de inserción: cada fila es el estado del precio **después** de un cambio. El precio vigente en una fecha es la última fila anterior a ella. Lo usará la exportación a contabilidad de la fase 7; en esta fase no tiene ruta de lectura.

| Columna         | Tipo                                 | Restricciones                                                                                                  |
| --------------- | ------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| `id`            | `uuid`                               | PK, `DEFAULT uuidv7()`                                                                                         |
| `business_id`   | `uuid NOT NULL`                      | FK `businesses`                                                                                                |
| `item_id`       | `uuid NOT NULL`                      | `price_history_item_fkey`: `(business_id, item_id)` → `catalog_items (business_id, id)`                        |
| `store_id`      | `uuid`                               | `price_history_store_fkey`: `(business_id, store_id)` → `stores (business_id, id)`; nulo = precio del catálogo |
| `kind`          | `text NOT NULL`                      | `IN ('catalog', 'store_set', 'store_removed')`                                                                 |
| `price`         | `integer`                            | `BETWEEN 0 AND 999999999`                                                                                      |
| `tax_rate`      | `smallint`                           | `IN (0, 19)`                                                                                                   |
| `cost`          | `integer`                            | `BETWEEN 0 AND 999999999`, neto                                                                                |
| `currency`      | `text NOT NULL DEFAULT 'CLP'`        | `= 'CLP'`                                                                                                      |
| `changed_at`    | `timestamptz NOT NULL DEFAULT now()` |                                                                                                                |
| `actor_user_id` | `uuid`                               | Sin clave foránea, como en `audit_log` (no debe impedir anonimizar una cuenta)                                 |
| `actor_name`    | `text NOT NULL`                      | Copia del nombre                                                                                               |

- `price_history_kind_fields_check`:

```sql
CHECK (
  (kind = 'catalog' AND store_id IS NULL AND tax_rate IS NOT NULL)
  OR (kind = 'store_set' AND store_id IS NOT NULL AND price IS NOT NULL
      AND tax_rate IS NULL AND cost IS NULL)
  OR (kind = 'store_removed' AND store_id IS NOT NULL AND price IS NULL
      AND tax_rate IS NULL AND cost IS NULL)
)
```

- `catalog`: `price`, `tax_rate` y `cost` del ítem tal como quedaron (`price` nulo solo en un servicio «a cotizar»; `cost` nulo si no se digitó o es un servicio). `store_set`: el precio propio del local. `store_removed`: el local vuelve al precio del catálogo.
- Se escribe en la misma transacción que el cambio y su auditoría: al crear un ítem; al editarlo, solo si cambia `price`, `taxRate` o `cost`; al fijar un precio de local distinto del que había; al quitar uno que existía. Lo que no cambia nada no escribe (igual que la auditoría).
- Índices: `price_history_business_changed_idx (business_id, changed_at, id)` (exportación por periodo) y `price_history_business_item_idx (business_id, item_id, changed_at)` (historia de un ítem).
- `erp_app`: `SELECT, INSERT`. Sin `UPDATE` ni `DELETE`. `erp_platform`: nada.
- El costo está aquí: quien lea esta tabla en la fase 7 necesita `catalog.cost.view` para verlo.
- Retención: nada se borra; el plazo lo fija T7.0 junto con la exportación (no es la decisión abierta 11, que es de la auditoría).
- **[Sin verificar; T2.2]** todo lo de esta tabla: dba no la probó.

### 3.7 `audit_log.acting_store_id` (0017) [Nuevo, D4]

Con D4, un cambio del catálogo puede venir de la caja con un PIN. La auditoría ya registra como actor **al cajero del PIN** (`memberActor(current)` recibe al miembro efectivo, que con un cajero activo es el cajero) **[Verificado en `business-access.service.ts`]**, pero no dice que fue con un PIN. Se agrega:

```sql
ALTER TABLE audit_log ADD COLUMN acting_store_id uuid;
ALTER TABLE audit_log ADD CONSTRAINT audit_log_acting_store_fkey
  FOREIGN KEY (business_id, acting_store_id) REFERENCES stores (business_id, id);
ALTER TABLE audit_log ADD CONSTRAINT audit_log_acting_store_check
  CHECK (acting_store_id IS NULL OR actor_kind = 'member');
```

- Significa: el cambio se hizo con un cajero activo, en un equipo de ese local. Nulo: con la cuenta.
- La llena `AuditService` a partir del contexto (`session.acting.storeId`) en **toda** entrada de un miembro, no solo del catálogo. No cambia quién lee una entrada: eso sigue dependiendo de `store_id`.
- `erp_app` ya tiene `INSERT` sobre toda la tabla **[Verificado: 0011]**; los disparadores de solo inserción no cambian. La plataforma no puede llenarla (`CHECK` y su política `actor_kind IN ('platform', 'system')`).
- `AuditEntryDto` agrega `actingStoreId: Uuid | null`; la pantalla de auditoría muestra «con PIN en <local>» (T2.6).
- **[Sin verificar; T2.2]** la migración contra una tabla con filas y `verify-database.sql`.

### 3.8 `businesses.logo_key` (0018) [Nuevo, D21]

```sql
ALTER TABLE businesses ADD COLUMN logo_key text;
ALTER TABLE businesses ADD CONSTRAINT businesses_logo_key_check CHECK (
  starts_with(logo_key, 'businesses/' || id::text || '/logo/')
  AND logo_key ~ '^businesses/[0-9a-f-]{36}/logo/[A-Za-z0-9_-]{22}$'
);
GRANT UPDATE (logo_key) ON businesses TO erp_app;
```

- Misma forma que `photo_key` (3.3): la clave no puede ser de otro negocio.
- No sube `revision` (como la foto): subir un logo no deja en conflicto el formulario de Ajustes, que hoy se monta con `key={business.revision}` **[Verificado]**.
- `erp_platform` tiene `SELECT` de toda la tabla, así que puede leer la columna; su DTO no la incluye y no la puede cambiar.
- **[Sin verificar; T2.2]** que `verify-database.sql` siga limpio con la columna nueva.

### 3.9 Notas de dba para fases siguientes

- **Bloqueos por columnas únicas.** Un `UPDATE` que cambia una columna de un índice único (`name_key`, `sku`) toma un bloqueo más fuerte que `FOR NO KEY UPDATE`, que choca con el `FOR KEY SHARE` que toman las claves foráneas al insertar filas que apuntan al ítem. En las fases 3 y 4, renombrar un producto bloqueará por un instante los movimientos o ventas que lo referencian. T3.0 y T4.0 lo tienen en cuenta. `price_history` también apunta al ítem, pero se escribe en la misma transacción que el cambio.
- **Categoría inactiva.** Que no reciba ítems nuevos lo protege solo el bloqueo del negocio de `write`. Si T4.0 deja de bloquear el negocio en cada escritura, la lectura de la categoría debe pasar a `FOR SHARE`.

### 3.10 Lo que se agrega a las pruebas existentes

- `access-tables.int-spec.ts`: permisos por columna y políticas de las cinco tablas nuevas, `UPDATE (logo_key)` de `businesses` y que `erp_app` no pueda cambiar `restricted_sale`.
- `verify-database.sql`: sin cambios; con 0012–0015 sigue limpio y detecta una política sin `TO`/`nullif` o un `GRANT` a `erp_platform` **[Verificado dba]**; con 0016–0018, **[Sin verificar; T2.2]**.
- `business-api.ts` → `snapshot()`: agrega `categories`, `catalog_items`, `item_barcodes`, `store_prices` y `price_history`.

---

## 4. Orden de las migraciones

| N.º  | Archivo                           | Tarea | Contenido                                                                         |
| ---- | --------------------------------- | ----- | --------------------------------------------------------------------------------- |
| 0012 | `0012_create_categories.sql`      | T2.2  | `categories` con `sort_key` y su índice                                           |
| 0013 | `0013_create_catalog_items.sql`   | T2.2  | `catalog_items` con `photo_key`, `restricted_sale`, `sort_key` y sus tres índices |
| 0014 | `0014_create_item_barcodes.sql`   | T2.2  | `item_barcodes`                                                                   |
| 0015 | `0015_create_store_prices.sql`    | T2.2  | `store_prices`                                                                    |
| 0016 | `0016_create_price_history.sql`   | T2.2  | `price_history` **[Nuevo]**                                                       |
| 0017 | `0017_add_audit_acting_store.sql` | T2.2  | `audit_log.acting_store_id` **[Nuevo]**                                           |
| 0018 | `0018_add_business_logo.sql`      | T2.2  | `businesses.logo_key` **[Nuevo]**: T2.5b y T2.8 no necesitan migración            |

Cada tabla nueva con RLS activada, forzada, su política y sus `GRANT` en el mismo archivo **[Decidido]**; ninguna rellena datos. Las columnas nuevas de 0017 y 0018 son nulas y sin valor por defecto: no reescriben las tablas.

**Deshacer (solo para desarrollo):** `ALTER TABLE businesses DROP COLUMN logo_key`, `ALTER TABLE audit_log DROP COLUMN acting_store_id`, `DROP TABLE price_history, store_prices, item_barcodes, catalog_items, categories` en ese orden y borrar las filas de 0012–0018 de `erp_migrations.applied_migrations` (si no, el migrador detecta que faltan). Fuera de un entorno local, **solo con confirmación explícita y un respaldo probado**; lo normal es corregir con una migración nueva **[Decidido: migraciones solo se agregan]**.

---

## 5. Permisos

### 5.1 Acciones nuevas en `PERMISSIONS` [D3, D5]

| Acción                       | Roles                       | Para                                                                                 |
| ---------------------------- | --------------------------- | ------------------------------------------------------------------------------------ |
| `catalog.view`               | todos                       | Ver categorías, ítems, códigos, precios por local de sus locales y buscar por código |
| `catalog.manage`             | `owner`, `manager`          | Crear y editar categorías, ítems, códigos y fotos (además, todos los locales: 5.2)   |
| `catalog.cost.view`          | `owner`, `manager`, `stock` | Recibir `cost`                                                                       |
| `catalog.store_price.manage` | `owner`, `manager`          | Fijar o quitar el precio propio de un local al que llega                             |

### 5.2 Límite por local y cajero activo [D3, D4]

```ts
/**
 * Puede cambiar el catálogo de todo el negocio (D3): rol `catalog.manage` y
 * membresía con todos los locales. Con un cajero activo se le pasan los roles
 * del cajero y los locales de **su membresía**, no el del dispositivo (D4).
 */
export function canManageCatalog(member: {
  readonly roles: readonly Role[];
  readonly storeIds: readonly string[];
}): boolean;
```

- **Rutas del catálogo general:** política `{ action: 'catalog.manage' }`, **sin** `account` (D4). Dentro de `write`, además `canManageCatalog({ roles: current.roles, storeIds: current.membershipStoreIds })`, o 403 `FORBIDDEN_ROLE`.
- **`membershipStoreIds` [Nuevo]:** `BusinessContext` hoy solo trae `storeIds`, que con un cajero activo es el local del dispositivo (`resolveCashier`) **[Verificado]**. T2.3 agrega `membershipStoreIds` (los locales de la membresía efectiva: los mismos `storeIds` sin cajero; los de la membresía del cajero con él). Nada más lo usa; el resto de los controles sigue con `storeIds`. Ver la pregunta de 0.4, punto 10.
- **Precio por local (R2):** **solo** en rutas con `:storeId` y `store: true`, que comprueban que la persona llegue a ese local (404 `STORE_NOT_FOUND`) y que esté activo al escribir (409 `STORE_INACTIVE`) **[Verificado en `evaluate`]**; sin `account` (D4). Con un cajero activo, «llegar» es ser el local del dispositivo. Ningún cuerpo ni consulta lleva un `storeId`.
- **Cuadro de quién escribe** (con la cuenta o con un PIN; con PIN siempre con los roles del cajero):

| Quién                                       | Catálogo general | Precio de un local                       |
| ------------------------------------------- | ---------------- | ---------------------------------------- |
| Dueño o administrador con todos los locales | Sí               | Cualquiera (con PIN: el del dispositivo) |
| Administrador limitado                      | 403              | Los suyos (con PIN: el del dispositivo)  |
| Cajero, bodega, recepción, profesional      | 403              | 403                                      |

- `cost` se **omite** de toda respuesta sin `catalog.cost.view` (R9). Quien puede escribirlo (D3) siempre puede verlo.
- **Logo (D21):** `settings.manage` (solo el dueño) con `account: true`: es gestión del negocio y `changeNeedsAccount('settings.manage')` ya lo exige **[Verificado]**.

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
 * con un 0 adelante; un UPC-E se expande a su UPC-A y sigue la misma regla;
 * EAN-8 y EAN-13 quedan igual.
 *
 * @returns `null` si no es un código válido (también los códigos internos).
 */
export function normalizeBarcode(code: string): string | null;
```

Casos: dígito correcto e incorrecto en cada largo, espacios en los bordes, letras, largos 7, 9 a 11 y 14, UPC-A y su EAN-13 dan lo mismo, un EAN-13 que empieza con `2` es un código normal (D8). `parseScaleBarcode()` **no existe** (D8: sin códigos de balanza).

**UPC-E (D14):** casos de expansión con cada último dígito (0 a 9), dígito verificador incorrecto y un código de 8 dígitos válido como EAN-8 y como UPC-E. La búsqueda por código prueba el literal, la expansión y por último el `sku` exacto.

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

`unit` admite solo enteros; `kg` y `l`, hasta 3 decimales con coma. Con D8 son también las que usará la caja en la fase 4 para la cantidad o el peso que la persona digita.

### 6.5 Permisos y origen de las fotos

- Las cuatro acciones de 5.1 y `canManageCatalog`.
- `mediaOrigin(appUrl)` se **mueve** de `apps/web/app/lib/csp.ts` a `@app/utils`, para que la api y la CSP usen la misma regla (R14, 10.4).

---

## 7. Contratos (`@app/types`)

T2.1 los crea en `packages/types/src/catalog.ts` y amplía `errors.ts`, `audit.ts` y el DTO del negocio. `restricted_sale` (D2) no aparece en ningún contrato.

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

// [Nuevo] D21: el DTO del negocio de la fase 1 agrega el logo (misma forma que la foto).
export interface BusinessDto {
  // …campos de la fase 1…
  logo: CatalogPhotoDto | null;
}

// [Nuevo] D4: la entrada de auditoría dice si el cambio se hizo con un PIN.
export interface AuditEntryDto {
  // …campos de la fase 1…
  /** Local del equipo donde había un cajero activo; `null` si fue con la cuenta. */
  actingStoreId: Uuid | null;
}
```

`price_history` no tiene contrato en esta fase: la exportación de la fase 7 define el suyo (D22).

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

Se reutilizan: `VALIDATION_FAILED`, `INVALID_REQUEST` (foto sin `Content-Length`), `FORBIDDEN_ROLE` (D3), `ACCOUNT_REQUIRED` (solo el logo, D21; el catálogo no lo usa por D4), `STORE_NOT_FOUND`, `STORE_INACTIVE`, `BUSINESS_SUSPENDED`, `PAYLOAD_TOO_LARGE`, `UNSUPPORTED_MEDIA_TYPE`, `TOO_MANY_REQUESTS`, `SERVICE_UNAVAILABLE` (Garage no responde). Los ids en `details` son del mismo negocio.

---

## 8. Rutas

Todas bajo `/api/businesses/:businessId` (abajo, `B`). Ninguna exige módulo **[Decidido]**. Las del catálogo que escriben **no** llevan `account` (D4): con un cajero activo se deciden por sus roles y el local del dispositivo (5.2). Las del logo sí lo llevan (D21).

| Método y ruta                                          | Política `business`                                                 | Entrada → salida                                                              | Errores propios                                                                                                           | Tarea                |
| ------------------------------------------------------ | ------------------------------------------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| `GET B/catalog/categories`                             | `catalog.view`                                                      | → 200 `CategoryDto[]` (también inactivas, ordenadas con D10)                  | —                                                                                                                         | T2.3                 |
| `POST B/catalog/categories`                            | `catalog.manage`                                                    | `CreateCategoryRequest` → 201 `CategoryDto`                                   | `CATEGORY_NAME_TAKEN`                                                                                                     | T2.3                 |
| `PATCH B/catalog/categories/:categoryId`               | `catalog.manage`                                                    | `UpdateCategoryRequest` → 200 `CategoryDto`                                   | `CATEGORY_NOT_FOUND`, `CATEGORY_CHANGED`, `CATEGORY_NAME_TAKEN`                                                           | T2.3                 |
| `GET B/catalog/items`                                  | `catalog.view`                                                      | `CatalogItemQuery` → 200 `Page<CatalogItemRowDto>` (`priceSource: 'catalog'`) | —                                                                                                                         | T2.3                 |
| `POST B/catalog/items`                                 | `catalog.manage`                                                    | `CreateCatalogItemRequest` → 201 `CatalogItemDto`                             | `CATEGORY_NOT_FOUND`, `CATEGORY_INACTIVE`, `*_NAME_TAKEN`, `SKU_TAKEN`, `BARCODE_TAKEN`                                   | T2.3 (códigos: T2.4) |
| `GET B/catalog/items/:itemId`                          | `catalog.view`                                                      | → 200 `CatalogItemDetailDto`                                                  | `ITEM_NOT_FOUND`                                                                                                          | T2.3 (precios: T2.4) |
| `PATCH B/catalog/items/:itemId`                        | `catalog.manage`                                                    | `UpdateProductRequest \| UpdateServiceRequest` → 200 `CatalogItemDto`         | `ITEM_NOT_FOUND`, `ITEM_CHANGED`, `CATEGORY_NOT_FOUND`, `CATEGORY_INACTIVE`, `*_NAME_TAKEN`, `SKU_TAKEN`, `BARCODE_TAKEN` | T2.3 (códigos: T2.4) |
| `PUT B/catalog/items/:itemId/photo`                    | `catalog.manage`; ruta de imagen (D18); límite `photos`             | bytes → 200 `CatalogItemDto`                                                  | `ITEM_NOT_FOUND`, `INVALID_IMAGE`                                                                                         | T2.5b                |
| `DELETE B/catalog/items/:itemId/photo`                 | `catalog.manage`                                                    | → 200 `CatalogItemDto`                                                        | `ITEM_NOT_FOUND`                                                                                                          | T2.5b                |
| `GET B/stores/:storeId/catalog/items`                  | `catalog.view`, `store`                                             | `CatalogItemQuery` → 200 `Page<CatalogItemRowDto>` (precio del local)         | —                                                                                                                         | T2.4                 |
| `PUT B/stores/:storeId/catalog/items/:itemId/price`    | `catalog.store_price.manage`, `store`                               | `SetStorePriceRequest` → 200 `StorePriceDto`                                  | `ITEM_NOT_FOUND`                                                                                                          | T2.4                 |
| `DELETE B/stores/:storeId/catalog/items/:itemId/price` | `catalog.store_price.manage`, `store`                               | → 204 (también si no había)                                                   | `ITEM_NOT_FOUND`                                                                                                          | T2.4                 |
| `GET B/stores/:storeId/catalog/lookup`                 | `catalog.view`, `store`                                             | `CatalogLookupQuery` → 200 `CatalogLookupResponse`                            | `ITEM_NOT_FOUND`                                                                                                          | T2.4                 |
| `PUT B/logo` **[Nuevo]**                               | `settings.manage`, `account`; ruta de imagen (D18); límite `photos` | bytes → 200 `BusinessDto`                                                     | `INVALID_IMAGE`                                                                                                           | T2.8                 |
| `DELETE B/logo` **[Nuevo]**                            | `settings.manage`, `account`                                        | → 200 `BusinessDto`                                                           | —                                                                                                                         | T2.8                 |

- El `PATCH` del ítem elige el DTO según el `kind` **guardado**.
- Los códigos van dentro del ítem (lista completa), no como rutas propias **[Propuesto]**: el alta con códigos es atómica, el cambio es una sola revisión y una sola entrada de auditoría.
- La búsqueda exacta por código tiene dos formas: `barcode` en el listado (pantalla) y `lookup` en un local (caja). Ninguna usa `:code` en la ruta. La cámara (D16) y el lector solo producen el texto del código: usan las mismas rutas.
- **Revisión (ux):** sube con datos y códigos (`PATCH`); **no** sube con la foto, el logo ni con precios por local, para que subir una imagen o cambiar el precio de un local no deje en conflicto un formulario abierto **[Propuesto]**.
- **Límite `photos`** **[Propuesto]** (R7): `[DEFAULT_RULE, { by: 'user', max: 30, windowMs: 15 * MINUTE }, { by: 'business', max: 120, windowMs: HOUR, shared: true }]`. Lo comparten fotos y logo. El resto usa el general.
- **`account-routes.spec.ts` (D4) [Nuevo]:** la primera prueba pasa a listar como escrituras abiertas a un cajero activo, además de `POST …/stores/:storeId/cashier`, las ocho rutas de arriba que escriben el catálogo (`POST` y `PATCH` de categorías e ítems, `PUT` y `DELETE` de la foto, `PUT` y `DELETE` del precio del local). Se nombran una por una: una ruta nueva que escriba sigue cerrada por defecto. La segunda prueba no cambia (`catalog.*` no entra en `changeNeedsAccount`) y cubre el logo. La tercera tampoco: el catálogo se lee con un cajero activo.

---

## 9. Flujos y concurrencia

### 9.1 Crear y editar (T2.3, T2.4)

Dentro de `access.write` (negocio bloqueado, controles repetidos):

1. `canManageCatalog({ roles: current.roles, storeIds: current.membershipStoreIds })` o 403 `FORBIDDEN_ROLE` (5.2; también con un cajero activo, D4).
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

Sin fila devuelta: se lee `item_id` del código y se lanza 409 `BARCODE_TAKEN` con `barcode`, `index` e `itemId`; la transacción entera se deshace, así que **en un alta no queda nada creado** (ux: alta atómica) **[Verificado dba]**.

8. **Historial de precios (D22) [Nuevo]:** en el alta, y en la edición si cambió `price`, `taxRate` o `cost`, una fila `catalog` en `price_history` con los tres valores como quedaron y el mismo actor que la auditoría.
9. Auditoría (sección 11), con el actor y, si hay un cajero activo, `acting_store_id`; `COMMIT`.

### 9.2 Desactivar

`PATCH` con `active: false`. No cambia códigos, precios por local ni la foto (D19). Un producto inactivo sigue apareciendo en la búsqueda por código con `active: false`: la caja decide no venderlo. Una categoría desactivada conserva sus ítems (D13).

### 9.3 Listado y búsqueda (T2.3)

- **Orden por `(sort_key, id)` (D10) [Nuevo]:** la ñ va después de la n y antes de la o (0.3). Cursor opaco `base64url([sortKey, id])` con el `sort_key` que la base devuelve de la última fila, validado como el de la auditoría (texto de hasta 400 caracteres e id válido); la siguiente página filtra `(sort_key, id) > ($1 COLLATE "C", $2)`. Página de 1 a 100 (R12). La web no reordena: muestra el orden de la api. Las categorías (`GET …/categories`, sin paginar) se ordenan igual.
- **[Verificado en T2.3]** El plan usa `catalog_items_business_sort_idx` con esa comparación, y `catalog.int-spec.ts` recorre el listado con páginas de 1, 2, 4 y 100 filas sin saltos, con nombres con ñ, nombres iguales en distintas categorías y nombres que solo difieren en la ñ («Pena», «Peña»).
- `q` (hasta 100, `cleanLine`): coincide por código exacto (si `normalizeBarcode(q)` es válido), `sku = upper(q)` o `strpos(name_key, nameKey(q)) > 0`. Se usa `strpos` y no `LIKE`/`ILIKE`, así `%`, `_` y `\` no son comodines y no hay nada que escapar (R12). Si alguna consulta futura usa `LIKE`, debe escaparlos.
- `barcode`: solo coincidencia exacta del código normalizado.
- `categoryId=none`: `category_id IS NULL`.
- Rendimiento sin `pg_trgm` **[Verificado dba, medido]**: con el índice `catalog_items_business_name_idx` (hoy `…_sort_idx`), la mayoría de las consultas mejoran, pero `categoryId=none` y una búsqueda **sin resultados** empeoran en páginas leídas (de 511 a 2256 y de 1092 a 20 295 _buffers_, respectivamente). **Medido en T2.3** (2026-12-15) con 20 000 ítems en cada uno de dos negocios, a través de la api: la mediana de cada consulta va de 9 a 23 ms, y el peor caso en la base, una búsqueda sin resultados, lee 14 154 _buffers_ en 11,8 ms; `categoryId=none` lee 793. Alcanza: `pg_trgm` no hace falta por ahora, y adoptarlo sería una decisión aparte, porque exige crear la extensión como superusuario.
- El listado trae los códigos (`array_agg` en subconsulta), `effectivePrice`, `priceSource` y la miniatura. `cost` solo con `catalog.cost.view`.

### 9.4 Búsqueda por código para la caja (T2.4)

`GET …/stores/:storeId/catalog/lookup?code=`:

1. `normalizeBarcode(code)`; si es `null`, 404 `ITEM_NOT_FOUND`. No hay paso de balanza (D8): un código que empieza con `2` se busca como cualquier otro.
2. Producto por `(business_id, code)`, precio propio del local si hay, y respuesta con `price` y `priceSource`.

### 9.5 Precio por local (T2.4)

`PUT`: `INSERT … ON CONFLICT (business_id, store_id, item_id) DO UPDATE`, fila `store_set` en `price_history` y auditoría `store_price.set`; el mismo precio no registra nada. `DELETE`: borra, fila `store_removed` y auditoría `store_price.removed`; sin fila, 204 sin registrar. Con un cajero activo, solo el local del dispositivo (D4). Gana el último (sin `revision`), con ambos cambios en la auditoría **[Propuesto]**.

### 9.6 Concurrencia

Toda escritura pasa por `write`, que bloquea la fila del negocio: dos cambios del catálogo del mismo negocio ocurren de a uno **[Verificado]**. Las restricciones únicas quedan como red. Pruebas con la carrera forzada:

| Caso                                                      | Resultado esperado                                                          |
| --------------------------------------------------------- | --------------------------------------------------------------------------- |
| Dos altas con el mismo nombre en la misma categoría       | Una 201 y una 409 `PRODUCT_NAME_TAKEN`                                      |
| Dos productos agregan el mismo código                     | Uno 200 y otro 409 `BARCODE_TAKEN`; el código queda en uno solo             |
| Dos ediciones con la misma revisión                       | Una 200 y una 409 `ITEM_CHANGED`                                            |
| Desactivar una categoría mientras se crea un ítem en ella | O el ítem queda creado antes, o 409 `CATEGORY_INACTIVE`                     |
| Dos precios distintos para el mismo local e ítem          | Queda uno; dos entradas de auditoría y de `price_history` en el mismo orden |
| Dos fotos para el mismo ítem (T2.5b)                      | Queda una; los objetos de la otra se borran (10.3)                          |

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
- Lectura con `express.raw`. El tipo enviado no decide nada más: el formato lo dan los bytes. `express.raw` drena el cuerpo antes de responder un 413 o un 415, así que tipo, `Content-Encoding` y `Content-Length` se comprueban antes, solo con las cabeceras (`assertImageContent`). **[Sin verificar]** que el proxy de Nitro pase el cuerpo binario intacto.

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
- **Cabeceras en `media.{$DOMAIN}` de Caddy (R5) [Propuesto]:** `Content-Security-Policy "default-src 'none'; sandbox"`, `Cross-Origin-Resource-Policy same-site`, `Cache-Control "public, max-age=31536000, immutable"` (solo en 2xx y 304, para que un 404 o un 502 no quede en caché), además del `X-Content-Type-Options nosniff` que ya tiene. Así un archivo servido por error como HTML no ejecuta nada, y las fotos solo se incrustan desde el mismo sitio. Para el navegador `localhost` y `media.localhost` **no** son el mismo sitio (comprobado en T2.7: Chromium bloquea la imagen con `ERR_BLOCKED_BY_RESPONSE.NotSameSite`), así que `compose.local.yaml` usa `cross-origin` (`MEDIA_RESOURCE_POLICY`) y el humo exige el valor que corresponde a cada stack.
- **[Sin verificar; T2.5a]** que el endpoint web de Garage devuelva el `Content-Type` guardado. El `Cache-Control` lo fija Caddy de todas formas (todas las claves son inmutables).
- **[Sin verificar]** `*.localhost` en Safari para la URL de desarrollo.

### 10.5 Logo del negocio (T2.8) [Nuevo, D21]

Reutiliza todo lo de 10.1 a 10.4; solo cambian la clave, la columna, el permiso y la auditoría.

- `PUT B/logo` con la misma ruta de imagen (`body: 'image'`, tipos, `Content-Length`, 8 MB, límite `photos`) y `PUT`/`DELETE` con `settings.manage` y `account: true` (5.2). Los controles corren antes de leer el cuerpo (R4).
- `encodePhoto` sin cambios: mismas dos variantes WebP (256 y 1024 px), que conservan la transparencia de un PNG. El comprobante de la fase 4 (T4.9) usa la de 1024.
- Clave `businesses/<businessId>/logo/<22 caracteres aleatorios>`, con objetos `<clave>/256.webp` y `<clave>/1024.webp`, en el bucket público.
- Orden igual que la foto (10.3): recodificar sin bloqueo, subir, `UPDATE businesses SET logo_key = $new, updated_at = now() WHERE id = $1 RETURNING old.logo_key` dentro de `write`, auditoría `business.logo_changed`, `COMMIT`, y borrar los objetos anteriores (D19) o, si falla la base, los recién subidos. La revisión del negocio no sube.
- `BusinessDto.logo` con `thumbnailUrl` y `fullUrl` armadas con `mediaOrigin(APP_URL)` (10.4). Los huérfanos entran en el mismo barrido de `later.md`.

---

## 11. Auditoría [D4, D21, D22]

Entidades nuevas en `AUDIT_ENTITIES`: `category`, `catalog_item`, `store_price`. La tabla acepta las acciones nuevas y las listas de texto **[Verificado dba]**. El logo usa la entidad `business` de la fase 1 **[Nuevo]**.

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
| `business.logo_changed` **[Nuevo]**                                | `business`                         | nulo       | hasLogo                                          |

Una edición es **una** entrada: cambio de `active` → `deactivated`/`reactivated`; si no, cambio de `price`, `taxRate` o `cost` → `price_changed`; si no, `updated`.

```ts
category: ['name', 'active'],
catalog_item: ['kind', 'name', 'categoryId', 'price', 'taxRate', 'currency', 'active', 'sku',
  'unit', 'minStock', 'cost', 'tracksExpiry', 'durationMinutes', 'bufferBeforeMinutes',
  'bufferAfterMinutes', 'requiresDeposit', 'barcodes', 'hasPhoto'],
store_price: ['itemId', 'price'],
business: ['name', 'rut', 'status', 'hasLogo'], // [Nuevo] se agrega hasLogo
```

La clave de la foto y la del logo no se guardan. Las entradas sin local (catálogo general, con el costo, y el logo) solo las ve el dueño; las de precio por local, también los administradores de ese local **[Decidido en la fase 1]**.

**Quién hizo el cambio con un PIN (D4) [Nuevo]:** el actor (`actor_user_id`, `actor_name`) es **el cajero del PIN**, no quien abrió la sesión del equipo: `memberActor(current)` ya recibe al miembro efectivo **[Verificado]**. Además, `acting_store_id` guarda el local del equipo (3.7), y la pantalla de auditoría lo muestra como «con PIN en <local>». `request_id` enlaza con los logs de esa solicitud. Quien puede leer cada entrada no cambia.

**Historial de precios (D22):** la auditoría no reemplaza a `price_history` (3.6), ni al revés: se escriben ambas en la misma transacción.

---

## 12. Pantallas (T2.6)

| Ruta                                      | Contenido                                                                                                                                                                                                                                                                                           |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/catalogo`                               | Productos y servicios: búsqueda `q` (nombre, `sku` o código), filtros tipo, categoría (incluida «Sin categoría»), estado y **local** (cambia a la ruta del local para ver su precio), paginación. Fila: miniatura, nombre, categoría, precio que rige y su origen («catálogo» o «precio del local») |
| `/catalogo/nuevo?tipo=producto\|servicio` | Alta, con códigos en el mismo envío                                                                                                                                                                                                                                                                 |
| `/catalogo/$itemId`                       | Ficha: datos, códigos, precio de cada local al que llega la persona, foto (subir con vista previa, reemplazar, quitar)                                                                                                                                                                              |
| `/catalogo/categorias`                    | Categorías: crear, renombrar, desactivar y reactivar; una inactiva muestra cuántos ítems conserva                                                                                                                                                                                                   |
| `/ajustes` (sección «Logo») **[Nuevo]**   | Solo el dueño con su cuenta (T2.8): subir con vista previa, reemplazar y quitar; sin logo, la imagen por defecto. Con un cajero activo, solo se ve                                                                                                                                                  |
| `/auditoria` **[Nuevo]**                  | Las entradas con `actingStoreId` muestran «con PIN en <local>» (D4)                                                                                                                                                                                                                                 |

Reglas para quien implemente:

- **Guardas por prefijo.** `app-shell.tsx` busca la sección con `item.to === pathname` **[Verificado]**: hay que buscarla por prefijo (`pathname === to || pathname.startsWith(to + '/')`), con una prueba de vitest de que `/catalogo/categorias` y `/catalogo/<id>` aplican «Sin acceso» y «Módulo desactivado» igual que `/catalogo`.
- **Entrada «Catálogo»** en `lib/navigation.ts` con `catalog.view`, sin módulo. Sin locales, la web sigue llevando al dueño a `/ajustes` (D11).
- **`lib/api.ts`** hoy solo envía JSON y corta a los 20 s **[Verificado]**: agregar un cuerpo binario (`Blob` con su tipo) y un plazo por solicitud (60 s para la foto), sin cambiar el resto.
- **Conflictos de revisión:** **no** copiar `key={business.revision}` de `BusinessForm` (`ajustes.tsx`), que vuelve a montar el formulario y borra lo escrito. Ante `ITEM_CHANGED`, conservar lo escrito, avisar y ofrecer recargar.
- Botones de escritura según `canManageCatalog` (con los locales de la membresía, 5.2) y `can(…, 'catalog.store_price.manage')`. **Con un cajero activo no se ocultan** (D4): se muestran según los roles del cajero, y el precio por local solo para el local del dispositivo. `readOnly` con el negocio suspendido. No se comparan nombres de rol **[Decidido, `AGENTS.md`]**. `/auth/me` debe entregar lo necesario para `membershipStoreIds` **[Sin verificar; T2.6]**.
- Códigos, tres formas (D16): **digitar**, **lector** (actúa como teclado: ráfaga terminada en Enter) y **cámara del teléfono** (12.1). El error de un código señala su posición (`barcodes.<índice>` o `details.index`) y, si es de otro producto, enlaza a él.
- **Imagen por defecto (D17) [Nuevo]:** un componente `ItemImage` muestra la miniatura o, si `photo` es `null`, una imagen neutra local (ícono de producto o de servicio, en el mismo tamaño y proporción), con texto alternativo «Sin foto». Es código de la web (SVG en línea o archivo de `public/`), nunca un archivo subido ni un objeto de Garage. Se usa en el listado, la ficha y, desde la fase 4, en la caja; el logo usa la misma idea con la inicial del negocio.
- Foto: `accept="image/jpeg,image/png,image/webp"`, vista previa con `URL.createObjectURL` (exige `blob:` en `img-src`, D20, en `csp.ts` y `csp.spec.ts`), envío del `File` como cuerpo. **[Sin verificar]** que Safari en iPhone convierta HEIC a JPEG; si no, `INVALID_IMAGE` `format` lo explica.
- Montos con `formatClp`; neto e IVA de referencia con `splitTax`; stock mínimo con `parseQuantity`/`formatQuantity`; aviso previo de nombre repetido con `isNameTaken` (decide la api). Orden de la lista según D10.
- **No** borrar `PRODUCTS` de `lib/demo`: lo usan caja, inventario e inicio **[Verificado]** y lo reemplazan las fases 3 y 4.

### 12.1 Cámara del teléfono (T2.6) [Nuevo, D16]

- **Componente** `components/barcode-scanner.tsx`, reutilizable por la caja (fase 4). Entrega el texto leído al mismo campo que el lector y la escritura a mano; no llama a la api por su cuenta.
- **Cuándo aparece:** botón «Escanear con la cámara» solo si `isSecureContext` y `navigator.mediaDevices?.getUserMedia` existen. Digitar sigue disponible siempre; si el permiso se niega o no hay cámara, un mensaje en español y vuelta a digitar.
- **Área de lectura amplia (lo pide D16):** la vista de la cámara ocupa todo el ancho de la pantalla; la guía visible es una franja horizontal de cerca del 90 % del ancho (los códigos EAN son anchos), y el decodificador analiza **todo el cuadro** o al menos esa franja completa, nunca un cuadrado pequeño al centro. Cámara trasera (`facingMode: { ideal: 'environment' }`) y resolución alta (`width: { ideal: 1920 }`); enfoque continuo y linterna si `getCapabilities()` los ofrece.
- **Lectura confiable:** se acepta un código solo si `normalizeBarcode` lo valida y se lee **igual dos veces seguidas**; al aceptarlo, vibración o sonido breve y la cámara se cierra.
- **Privacidad y recursos:** los cuadros se procesan en el teléfono y nunca se envían; al cerrar, al aceptar o al ocultarse la página (`visibilitychange`) se detienen todas las pistas (`track.stop()`).
- **Librería: `barcode-detector/ponyfill`** (MIT, sobre `zxing-wasm`), aprobada el 2026-12-11. Versión exacta; limitar a `ean_13`, `ean_8`, `upc_a`, `upc_e`; se carga con `import()` solo al abrir la cámara. Por defecto baja el `.wasm` desde jsDelivr: hay que servirlo desde el propio origen con `prepareZXingModule({ overrides: { locateFile } })`. Debe pasar `pnpm audit:prod`.
- **CSP y Permissions-Policy:** `getUserMedia` no depende de la CSP y un `<video>` con `srcObject` tampoco. Pero:
  - Hoy **no se envía** `Permissions-Policy` **[Verificado: Caddyfile y `start.ts`]**, y sin ella el navegador permite la cámara al mismo origen. T2.6 la declara explícita en el bloque `{$DOMAIN}` del `Caddyfile`: `Permissions-Policy: camera=(self), microphone=(), geolocation=()`, para que nadie la cierre por accidente y para negar lo que no se usa. Una prueba del humo comprueba la cabecera.
  - La librería usa WebAssembly: `buildCsp` agrega `'wasm-unsafe-eval'` a `script-src`; si usa un worker desde `blob:`, `worker-src 'self' blob:`; el `.wasm` se pide al propio origen (`connect-src 'self'` ya lo permite). Cada cambio va con su caso en `csp.spec.ts`. Nunca `unsafe-eval`.
- **[Sin verificar; T2.6]** lectura real en un iPhone y un Android de gama media, con códigos impresos pequeños y con poca luz.

---

## 13. Plan por tareas y casos de prueba

### 13.1 Cambios aplicados a `phase-2.md` (2026-12-11)

1. **Antes de T2.1:** las correcciones de la fase 1 ya están hechas (sección «Antes de la fase 2»); falta integrarlas en `develop`.
2. **T2.1:** sin `parseScaleBarcode()` (D8). Entran `normalizeBarcode` (formatos según D14), `splitDocumentTax`, `effectivePrice`, `parseQuantity`/`formatQuantity`, `hasVisibleText`, `canManageCatalog`, `mediaOrigin` (movida desde la web), `NAME_KEY_UNICODE_VERSION` y los contratos de la sección 7 (con `BusinessDto.logo` y `AuditEntryDto.actingStoreId`).
3. **T2.2:** migraciones 0012–0018: las cuatro que probó dba, con `sort_key` (D10) y `restricted_sale` (D2), más `price_history` (D22), `audit_log.acting_store_id` (D4) y `businesses.logo_key` (D21).
4. **T2.5 se divide:** **T2.5a** (dependencias, llave y variables de Garage, cliente S3, Garage en Testcontainers, `encodePhoto`, `mem_limit`, sharp en `amd64`/`arm64`), que **no depende de las tablas** y va en la ola 2 (en curso); y **T2.5b** (cuerpo binario, rutas de foto, límite `photos`, cabeceras de `media.`, origen único, arnés), después de T2.3 y T2.5a.
5. **T2.6** depende además de T2.5b para la foto (puede avanzar por partes) e incluye la cámara (D16), la imagen por defecto (D17), `Permissions-Policy` y «con PIN» en la auditoría.
6. **Tarea nueva T2.8, logo del negocio (D21):** rutas, auditoría y sección en Ajustes; depende de T2.5b.
7. **`later.md`:** `names:rekey` (antes de actualizar Node si cambia Unicode) y barrido de imágenes huérfanas (fotos y logos).
8. **`phase-7.md`:** la exportación a contabilidad usa `price_history` (D22).
9. Olas: 1) T2.0 y las correcciones de la fase 1 (hecho); 2) T2.1, T2.2 y T2.5a; 3) T2.3; 4) T2.4 y T2.5b; 5) T2.6 y T2.8; 6) T2.7.

### 13.2 Detalle

| Tarea     | Archivos principales                                                                                                                                                                                                                                                                          | Casos de prueba (además de los criterios comunes de `README.md`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Verificación                                                                                  |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| **T2.1**  | `packages/utils/src/{barcode,tax,price,quantity,media}.ts`, `text.ts`, `name.ts`, `permissions.ts`; `packages/types/src/{catalog,errors,audit,index}.ts`; `apps/web/app/lib/csp.ts` (importa `mediaOrigin`)                                                                                   | Códigos: casos de 6.2. `splitTax`: casos de 6.3, error con decimales, `NaN` y enteros no seguros. `splitDocumentTax`: separación única distinta de la suma por línea. `effectivePrice`: con y sin precio de local, servicio a cotizar. `parseQuantity`: `'1,5'` kg → 1500, `'1,2345'` kg → `null`, `'2,5'` unit → `null`, negativos y vacío; ida y vuelta con `formatQuantity`. `hasVisibleText`: `'⠀'` (U+2800), solo uso privado, `'̃'` suelto → falso; `'Ñ'`, `'7'`, `'#'` → verdadero. `canManageCatalog`: dueño y administrador con todos los locales sí; limitado, cajero y bodega no; con los locales de la membresía de un dueño aunque haya un cajero activo (D4). Formatos de código según el resultado de D14. `can()` de las cuatro acciones. Versión de Unicode fijada. `mediaOrigin` igual que antes en `csp.spec.ts`. Cobertura 100 %                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | `pnpm --filter @app/utils test`, `check:cjs`, `pnpm typecheck`, `pnpm --filter @app/web test` |
| **T2.2**  | Migraciones 0012–0018, `access-tables.int-spec.ts`, `business-api.ts` (`snapshot`)                                                                                                                                                                                                            | Repetir como pruebas permanentes lo que dba probó: sin contexto 0 filas; con A nada de B se lee, cambia ni inserta; **R1**: código, precio o ítem de A apuntando a filas de B → falla por la clave compuesta; `CHECK` (producto sin precio o unidad, servicio con `sku`, `tax_rate` 7, `currency` USD, código de 12 dígitos, `photo_key` de **otro** negocio); `NULLS NOT DISTINCT` (dos sin categoría iguales fallan; con y sin categoría, o producto y servicio iguales, pasan); `erp_app` no actualiza `kind` ni `currency` ni borra ítems o categorías; `erp_platform` no toca ninguna; `verify-database.sql` limpio. Además: `isUniqueViolation` recibe los nombres de 3.3 desde `pg` (dba no lo probó). **[Nuevo]** D10: orden «n» < «nube» < «ñandú» < «oca» y «ñoqui» antes que «zapallo»; `sort_key` no se puede escribir; el plan usa los índices de `sort_key` con la comparación del cursor. D2: `restricted_sale` en `false`, un servicio con `true` falla, `erp_app` no la cambia. D22: `price_history` con su `CHECK` por tipo, sin `UPDATE` ni `DELETE`, clave compuesta contra ítems y locales de otro negocio. D4: `acting_store_id` de otro negocio falla, la plataforma no la llena. D21: `logo_key` de otro negocio falla; `erp_app` solo cambia `logo_key` de su negocio                                                                                                                                                                                                                            | `pnpm test:int`                                                                               |
| **T2.3**  | `modules/catalog/` (controlador, servicio, repositorios, DTO, cursor), `services.ts`, `business-route-cases.ts` (`categoryId` e `itemId` en `Ids` y `FOREIGN_PARAMS`)                                                                                                                         | Permisos: cajero, bodega, recepción y profesional → 403 al escribir; administrador limitado → 403 `FORBIDDEN_ROLE`; **D4**: dueño (todos los locales) con su PIN activo → crea y edita (201/200), la auditoría tiene al cajero como actor y `acting_store_id` del dispositivo; administrador limitado con su PIN → 403 `FORBIDDEN_ROLE`; cajero → 403; `account-routes.spec.ts` lista las ocho rutas como excepciones; **D22**: alta y cambio de precio, impuesto o costo escriben una fila `catalog` en `price_history`, un cambio de nombre no; **D10**: listado con ñ en orden y sin saltos entre páginas; **R9**: `cost` ausente (la propiedad no existe) para cajero y presente para bodega; campo desconocido en el cuerpo → 400. Duplicados: `'Pan Amasado'` vs `' pan  amasado '` vs `'Pán amasado'` → 409; `'Peña'` vs `'Pena'` → ambos; mismo nombre en otra categoría → se crea. `SKU_TAKEN` con `itemId`. Revisión vieja → `ITEM_CHANGED`; sin cambios → misma revisión y sin auditoría. Servicio a cotizar → 201; producto sin precio → 400. Categoría ajena en el cuerpo → `CATEGORY_NOT_FOUND` (`foreignInBody`); inactiva → `CATEGORY_INACTIVE`; desactivarla deja sus ítems. **R12**: `q` con `%`, `_` y `\` busca esos caracteres literalmente; `q` de 101 → 400; `limit` 101 → 400. Paginación sin saltos con nombres iguales en distintas categorías; `categoryId=none`; `barcode` exacto. Auditoría según 11. Carreras de 9.6. Negocio suspendido → 403 al escribir. Medición con 20 000 ítems (9.3) | `pnpm test`, `pnpm test:int`                                                                  |
| **T2.4**  | `modules/catalog/` (códigos, precios por local, listado del local, búsqueda), arnés con consulta en `IsolationCase`                                                                                                                                                                           | Alta con 3 códigos y uno ajeno → 409 `BARCODE_TAKEN` con `index` e `itemId` y **ningún** producto ni código creado; **R11**: UPC-A y su EAN-13 en la misma lista → 400, y el UPC-A de un EAN-13 ya guardado → 409; quitar un código lo libera; servicio con `barcodes` → 400; carrera del mismo código → uno solo. **R2**: el precio por local solo existe en rutas con `:storeId`; administrador de su local → 200; local ajeno → 404 `STORE_NOT_FOUND`; inactivo → 409 `STORE_INACTIVE`; con cajero activo → 200 en el local del dispositivo y 404 `STORE_NOT_FOUND` en otro (D4); filas `store_set` y `store_removed` en `price_history` (D22); quitarlo → `priceSource: 'catalog'`; mismo precio → sin auditoría; precio por local no sube la revisión del ítem. Listado del local con `effectivePrice`. Búsqueda por código: 12 y 13 dígitos dan lo mismo; un EAN-13 que empieza con `2` se busca como cualquiera (D8); inválido, inexistente o de otro negocio → 404; inactivo → 200 con `active: false`; el mismo código en ambos negocios devuelve el propio                                                                                                                                                                                                                                                                                                                                                                                                                                                      | `pnpm test:int`                                                                               |
| **T2.5a** | `apps/api/src/infra/storage/` (cliente S3, `encodePhoto`, semáforo), `env.validation.ts`, `compose.yaml` (variables y `mem_limit`), `.env.example`, `infra/scripts/garage-init.sh` (segunda llave), `test/support/images.ts`                                                                  | **R3**: JPEG con GPS y orientación 6 → sin EXIF y girada; PNG con transparencia; WebP animado → un cuadro; GIF, SVG renombrado, HTML y PDF → `format` sin llamar a sharp (espía); JPEG truncado → `unreadable`; PNG de 10 000 × 5 000 → `too_many_pixels`; tamaños ≤ 256 y ≤ 1024; plazo vencido → `unreadable`. **R7**: tres a la vez → la tercera espera. **R15**: un error de S3 o de sharp no deja su mensaje en el log. **R6**: con la llave de la api, escribir en el bucket privado → acceso denegado. Con Garage real: subir, leer por el endpoint web, borrar. Sin las variables `S3_*` la api no arranca y nombra la variable. sharp carga en `amd64` y `arm64`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `pnpm test`, `pnpm test:int`, `docker buildx build --platform linux/amd64,linux/arm64`        |
| **T2.5b** | `http/routes.ts` y `csrf.ts` (`body: 'image'`), `rate-limit.ts` (`photos`), rutas de foto, `infra/caddy/Caddyfile` (cabeceras de `media.`), origen único (10.4), arnés con cuerpo binario                                                                                                     | **R4**: sin sesión, de otro negocio o sin rol → la respuesta llega sin leer el cuerpo (se envía un cuerpo que nunca termina y la respuesta igual llega); sin `Content-Length` → 400; `Content-Length` de 9 MB → 413 sin leer; `text/plain` o `multipart/form-data` → 415; `Origin` ajeno → 403. HTML con `image/jpeg` → `INVALID_IMAGE`. Foto válida → URLs que responden por `media.`; reemplazar → objetos anteriores borrados; quitar → objetos borrados; fallo de la base tras subir → objetos nuevos borrados; Garage caído → 503 sin cambios; dos subidas a la vez → una foto y sin objetos sobrantes; desactivar el ítem conserva la foto (D19); la clave no contiene el nombre del archivo ni el id del ítem (**R8**); la foto no sube la revisión. **R7**: límite por persona y por negocio → 429. **R5**: cabeceras CSP, CORP y `Cache-Control` en `media.`. **R14**: el origen de las URLs coincide con `mediaOrigin(APP_URL)`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `bun run test:int`, `bun run smoke`                                                           |
| **T2.6**  | `apps/web/app/routes/_app/catalogo*.tsx`, `auditoria.tsx`, `components/layout/app-shell.tsx`, `components/barcode-scanner.tsx`, `components/item-image.tsx`, `lib/navigation.ts`, `lib/api.ts`, `lib/csp.ts`, `lib/validation.ts`, `infra/caddy/Caddyfile` (`Permissions-Policy`), `smoke.sh` | vitest: guardas por prefijo (12); esquemas zod que reflejan los DTO (precio entero, cantidades, códigos con `isValidBarcode`); `lib/api.ts` envía un `Blob` con su tipo y respeta el plazo; CSP con `blob:` en `img-src` (y lo que pida la librería de la cámara); botones según permisos, también con un cajero activo (D4); imagen por defecto sin foto (D17); el escáner acepta solo un código válido leído dos veces y detiene la cámara al cerrar; «con PIN en <local>» en la auditoría. Humo: `Permissions-Policy` con `camera=(self)`. Prueba manual: lectura con la cámara en un iPhone y un Android (12.1), 360 px, teclado, lector simulado, foto con vista previa, conflicto de revisión sin perder lo escrito, negocio suspendido en solo lectura                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | `pnpm --filter @app/web test`, `pnpm --filter @app/web build`                                 |
| **T2.7**  | Playwright, `smoke.sh`                                                                                                                                                                                                                                                                        | Playwright: crear un producto con código y foto, buscarlo por código, fijar un precio de local, subir el logo. Humo **solo local** (no en el VPS): subir una imagen por la api y leerla por `media.` con su `Content-Type` y las cabeceras de R5. Revisión de código y auditoría de seguridad con foco en la subida. Anotar que Garage no tiene respaldo. Auditoría de seguridad también de los elementos [Nuevo] (0.4 punto 11) y de R10 aceptado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | `pnpm test:web`, `pnpm smoke`                                                                 |
| **T2.8**  | Rutas del logo (`modules/businesses/`), `BusinessDto`, `AUDIT_ALLOWED_FIELDS`, `routes/_app/ajustes.tsx`                                                                                                                                                                                      | Solo el dueño con su cuenta: con un cajero activo → 403 `ACCOUNT_REQUIRED` (la segunda prueba de `account-routes.spec.ts` lo exige); administrador → 403. Los mismos casos de R4, R7 y R8 que la foto. Reemplazar → objetos anteriores borrados; quitar → `logo: null`; la revisión del negocio no sube y el formulario de Ajustes conserva lo escrito; auditoría `business.logo_changed` con `hasLogo`; la plataforma no recibe el logo; clave de otro negocio → `CHECK`. Web: vista previa, imagen por defecto                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | `bun run test:int`, `bun run --filter @app/web test`                                          |

Casos de aislamiento nuevos (`business-route-cases.ts`): las 15 rutas de la sección 8 (13 del catálogo y 2 del logo); `FOREIGN_PARAMS` con `categoryId` → `CATEGORY_NOT_FOUND` e `itemId` → `ITEM_NOT_FOUND`; `foreignInBody` en alta y edición de ítems (categoría ajena); `IsolationCase` admite consulta (`lookup`) y cuerpo binario (foto); el mundo de prueba crea en cada negocio una categoría y un producto con el **mismo** código.

---

## 14. Riesgos

| Riesgo                                                                                                     | Mitigación                                                                                                                                                                                                                                |
| ---------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Recodificar fotos consume CPU y memoria de la api                                                          | 8 MB, 40 MP, 10 s, dos a la vez, límites por persona y negocio, `mem_limit`; la salud no depende de Garage                                                                                                                                |
| Una falla explotable en un decodificador de imágenes                                                       | Firma de bytes antes de sharp, `failOn: 'warning'`, contenedor sin capacidades y de solo lectura **[Verificado en `compose.yaml`]**, llave de Garage solo del bucket público (R6), auditoría de dependencias en CI («Antes de la fase 2») |
| Contenido activo servido desde `media.`                                                                    | Solo se escribe WebP recodificado; Caddy agrega `CSP: default-src 'none'; sandbox` y `nosniff`                                                                                                                                            |
| Objetos huérfanos en el bucket público                                                                     | Claves aleatorias sin datos del ítem; barrido en `later.md`                                                                                                                                                                               |
| Fotos sin respaldo                                                                                         | En `later.md`; bloquea el primer despliegue con usuarios reales                                                                                                                                                                           |
| Búsqueda sin índice de texto                                                                               | Dos consultas ya empeoran (9.3); T2.3 vuelve a medir; `pg_trgm` como decisión aparte                                                                                                                                                      |
| `name_key` cambia con una actualización de Node                                                            | Versión de Unicode fijada en una prueba; `names:rekey` en `later.md`                                                                                                                                                                      |
| Sin códigos de balanza (D8)                                                                                | Los productos a granel se venden digitando el peso en la caja (fase 4); un código `2…` es un código normal                                                                                                                                |
| Bloqueo del negocio en cada escritura; bloqueos por columnas únicas                                        | Bien para el catálogo; T3.0 y T4.0 lo revisan (3.9, 0.4 punto 6)                                                                                                                                                                          |
| Orden con ñ                                                                                                | `sort_key` con intercalación `"C"` (D10); T2.2 prueba índice y cursor                                                                                                                                                                     |
| **R10 aceptado (D4):** con el PIN de un dueño o administrador se cambian precios y productos desde la caja | Bloqueo del PIN tras 5 fallos, local del dispositivo, límites, auditoría con el cajero y `acting_store_id`; el logo y la gestión del negocio siguen con la cuenta                                                                         |
| Un código de 8 dígitos puede ser EAN-8 o UPC-E (D14)                                                       | Buscar el literal y después la expansión; casos en T2.1                                                                                                                                                                                   |
| Librería de la cámara: dependencia nueva que procesa imágenes                                              | `barcode-detector`, versión fija; `pnpm audit:prod`, carga diferida, `.wasm` propio, CSP mínima (12.1)                                                                                                                                    |
| Elementos [Nuevo] sin revisión de dba ni seguridad                                                         | dba en T2.2, seguridad en T2.7 (0.4 punto 11)                                                                                                                                                                                             |

---

## 15. Requisitos de seguridad: dónde se cumplen

| Req.                                                                                                                                             | Dónde               | Prueba (tarea)          |
| ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------- | ----------------------- |
| R1 Claves foráneas compuestas                                                                                                                    | 3.1–3.5             | T2.2                    |
| R2 Precio por local solo con `:storeId` y `store: true`                                                                                          | 5.2, 8              | T2.4                    |
| R3 Firma de bytes, 40 MP, `pages: 1`, plazo, `failOn`, WebP sin metadatos                                                                        | 10.2                | T2.5a                   |
| R4 Autorizar antes de leer, `Content-Length`, 8 MB, 415                                                                                          | 10.3                | T2.5b                   |
| R5 CSP `sandbox`, CORP y `Cache-Control` en `media.`                                                                                             | 10.4                | T2.5b, T2.7             |
| R6 Llave de Garage de la api solo para el bucket público; `S3_*` solo en la api                                                                  | 10.1                | T2.5a                   |
| R7 Límite por persona y negocio, semáforo, `sharp.cache(false)`, `mem_limit` (también el logo)                                                   | 8, 10.1, 10.2, 10.5 | T2.5a, T2.5b, T2.8      |
| R8 Claves sin datos del archivo; subir → actualizar → borrar en fallo; reemplazadas y de ítems desactivados (D19)                                | 10.3                | T2.5b                   |
| R9 `cost` omitido sin permiso; `forbidNonWhitelisted`                                                                                            | 5.2, 7.2            | T2.3                    |
| R10 **Riesgo aceptado (D4):** escrituras del catálogo con un cajero activo, según sus roles y el local del dispositivo; logo con `account: true` | 0.3, 5.2, 8, 11     | T2.3, T2.4, T2.5b, T2.8 |
| R11 UPC-A normalizado antes del `UNIQUE`                                                                                                         | 3.4, 6.2            | T2.1, T2.4              |
| R12 Comodines sin efecto, `q` ≤ 100, página ≤ 100                                                                                                | 9.3                 | T2.3                    |
| R14 Una sola fuente para la CSP y las URLs de fotos                                                                                              | 6.5, 10.4           | T2.1, T2.5b             |
| R15 Errores de S3 y sharp envueltos; en el log solo clase y código                                                                               | 10.2                | T2.5a                   |
| R16 **[Nuevo]** Cámara: solo con contexto seguro, `Permissions-Policy: camera=(self)`, cuadros solo en el teléfono, sin CDN                      | 12.1                | T2.6, T2.7              |

---

## 16. Qué se verificó y qué no

**Verificado por dba** (PostgreSQL 18.7 desechable, roles reales, migraciones 0001–0015 corregidas, 118 de 118 resultados esperados; el contenedor y su volumen se eliminaron): RLS sin contexto y entre negocios; claves compuestas contra filas de otro negocio; `MATCH SIMPLE` con categoría nula; `UNIQUE NULLS NOT DISTINCT`; todos los `CHECK`, incluido `photo_key` de otro negocio; permisos por columna de `erp_app`; `erp_platform` sin acceso; las cuatro pruebas de RLS de `CLAUDE.md` y `verify-database.sql` sin cambios (con controles negativos); acciones y entidades nuevas en `audit_log`; el error 25P02 tras un 23505 y la alternativa `ON CONFLICT DO NOTHING`; `RETURNING old.photo_key` con permisos por columna; `name_key` largo en los índices; orden con ñ (`es-CL-x-icu` en expresión) y el efecto del índice nuevo en las consultas medidas.

**Verificado por mí** (lectura del código y del repositorio, salvo donde se indica):

- **2026-12-11, al registrar la aprobación:** `resolveCashier` limita al cajero al local del dispositivo y `memberActor(current)` usa al miembro efectivo; `account-routes.spec.ts` deja abierta a un cajero solo «cambiar de cajero» y cierra la lectura del equipo, las invitaciones y la auditoría; `changeNeedsAccount` cubre `members.manage` y `settings.manage`; `settings.manage` es solo del dueño; `cleanLine` quita `\p{Cc}` (incluido U+007F); `audit_log` da `INSERT` de toda la tabla a `erp_app`; `businesses` da a `erp_app` `UPDATE` por columnas; no se envía `Permissions-Policy`; la cookie es `__Host-erp_at`; `Origin` y tipo de contenido se comprueban antes de los límites; `pnpm audit:prod` está en CI.

- Existen y se comportan como se describe: `BusinessAccessService.write`, `resolveCashier` (con cajero activo, solo el local del dispositivo), el orden de `guardsFor` (controles antes de leer el cuerpo), `assertJsonContent`, `isUniqueViolation`, `AuditService.record`, `parseBody` con `forbidNonWhitelisted`, `can`/`isAction`, `nameKey`, `CursorQuery`/`Page`, el arnés de aislamiento.
- Solo existe la extensión `btree_gist`; Garage, sus buckets, `media.` y el humo de S3 existen; la api no recibe ninguna variable `S3_*`; `images.ts` no tiene Garage; `garage-init.sh` crea una sola llave con acceso a ambos buckets.
- La CSP deriva `media.<host>` de `VITE_APP_URL`, solo en producción, y `.env.example` define otro origen para `MEDIA_PUBLIC_URL`.
- `app-shell.tsx` compara la ruta exacta; `lib/api.ts` envía solo JSON y corta a 20 s; `BusinessForm` se monta con `key={business.revision}`; `PRODUCTS` lo usan caja, inventario e inicio; sin locales, la web lleva a `/ajustes`.
- `node:24.22.3-alpine`: Unicode 17.0, ICU 78.3; Node 25.9.0 del equipo: Unicode 17.0, ICU 78.2 (`docker run` y `node -e`).
- sharp 0.35.6 sin script de instalación, con paquetes `linuxmusl` `x64` y `arm64` ([registro de npm](https://registry.npmjs.org/sharp/latest)); opciones `failOn`, `limitInputPixels` (por defecto 268 402 689), `autoOrient` y `pages` ([documentación de sharp](https://sharp.pixelplumbing.com/api-constructor)).

**Sin verificar** (cada tarea lo comprueba):

- Jest y el nombre de la restricción en `error.constraint` desde `pg` (dba no los probó; T2.2).
- **Todo lo marcado [Nuevo]:** `sort_key` (columna generada `STORED`, literal `E'n'`, índices y cursor), `restricted_sale`, `price_history`, `audit_log.acting_store_id`, `businesses.logo_key` y su efecto en `verify-database.sql` (T2.2); `membershipStoreIds` y `/auth/me` (T2.3, T2.6); cámara y `Permissions-Policy` (T2.6).
- Lectura de UPC-E y de la cámara con productos y teléfonos reales (T2.6).
- sharp en la imagen Alpine con `pnpm deploy`, en `amd64` y `arm64`; salida sin EXIF; `.timeout()` cortando una imagen lenta (T2.5a).
- Sumas de verificación del SDK v3 contra Garage v2.4.1; `Content-Type` servido por el endpoint web; permisos de una llave limitada a un bucket (T2.5a).
- `express.raw` rechazando por `Content-Length` sin leer; cuerpo binario por el proxy de Nitro (T2.5b).
- El valor de `mem_limit` (T2.5a).
- HEIC desde Safari en iPhone; `*.localhost` en Safari (T2.6).
- Regla de redondeo del SII para el neto de una boleta.
