# Fase 2: catálogo

**Estado: lista para cerrar.** Diseño **aprobado el 2026-12-11** ([docs/design/phase-2.md](../design/phase-2.md), decisiones D1 a D22 en la sección 0). Todo está en `develop`; falta que una persona pruebe la cámara y las fotos en teléfonos reales (ver «Estado al 2026-12-16»).

## Para quien se suma

1. Lee [CLAUDE.md](../../CLAUDE.md), el [diseño de la fase 2](../design/phase-2.md) y [README.md](README.md) (ramas, pull requests y cuándo una tarea está terminada).
2. Elige una tarea cuyas dependencias ya estén en `develop` y anota tu nombre en la columna «Persona».
3. Crea tu rama desde `develop`, por ejemplo `feat/t2-1-catalog-rules`, y abre un pull request por tarea.
4. Tus casos de prueba están en la sección 13.2 del diseño, y los requisitos de seguridad, en la 15.

**Un `.env` anterior a la fase 2** necesita `S3_MEDIA_ACCESS_KEY_ID` y `S3_MEDIA_SECRET_ACCESS_KEY` (ver `.env.example`) y volver a correr `bun run infra:init`; sin ellas la api no arranca. El límite de memoria de la api es `1536m`, porque un PNG de 16 bits entrelazado puede llegar a 1,2 GiB.

### Plan por olas

Las columnas de agentes son para quien trabaje con Claude Code; quien programe a mano usa «Revisa» como lista de lo que hay que revisar.

| Ola | Tarea | Qué se hace | Implementa | Revisa |
| --- | ----- | ----------- | ---------- | ------ |
| 0 | T2.0 ✔ | Diseño y decisiones | `arquitecto` | `reviewer` |
| 0 | T2.5a ✔ | Base para guardar y procesar fotos | `backend` | `seguridad`, `reviewer` |
| 1 | T2.1 ✔ | Reglas compartidas: códigos, IVA, cantidades, permisos | `backend` | `qa`, `reviewer` |
| 1 | T2.2 ✔ | Tablas, orden con ñ e historial de precios | `dba` | `seguridad`, `reviewer` |
| 1 | Maquetas | Pantallas, cámara, imagen por defecto y logo | `ux`, `redactor-ux` | El dueño del producto elige |
| 2 | T2.3 ✔ | Api: crear, editar y buscar productos y servicios | `backend` | `qa`, `seguridad` |
| 3 | T2.4 ✔ | Códigos y precios por local | `backend` | `qa`, `reviewer` |
| 3 | T2.6a ✔ | Pantallas de categorías, lista y ficha | `frontend` | `qa`, `reviewer` |
| 4 | T2.5b ✔ | Subir, cambiar y quitar la foto | `backend` | `seguridad`, `qa` |
| 4 | T2.6b ✔ | Códigos (digitar, lector y cámara) y precios por local | `frontend` | `qa`, `accesibilidad` |
| 5 | T2.6c ✔ | Foto con vista previa e imagen por defecto | `frontend` | `accesibilidad` |
| 5 | T2.8 ✔ | Logo del negocio en Ajustes | `backend`, `frontend` | `seguridad`, `qa` |
| 6 | T2.7 | Pruebas completas y cierre | `qa`, `documentador` | `reviewer`, `seguridad` |

T2.4 y T2.5b tocan el mismo módulo y el mismo archivo de pruebas de aislamiento: aunque puedan empezar juntas, hay que integrarlas una después de la otra.

**Prueba una persona:** la cámara en un iPhone y un Android reales, las fotos tomadas con iPhone y las pantallas a 360 px.

## Estado al 2026-12-16

- **En `develop`:** T2.1 a T2.6c, T2.8 y el cierre de T2.7. Pasan lint, formato, tipos, las pruebas unitarias y de integración y la construcción de las imágenes; en el stack local con las imágenes de producción, el humo (57 controles) y Playwright (8 pruebas, entre ellas el catálogo de punta a punta).
- **Encontrado al cerrar:** con `DOMAIN=localhost` el navegador bloqueaba toda foto y logo, porque `localhost` y `media.localhost` no son el mismo sitio para `Cross-Origin-Resource-Policy`. El stack local usa `cross-origin`; producción sigue con `same-site`.
- **Falta, a cargo de una persona:** leer códigos con la cámara en un iPhone y un Android reales, subir fotos tomadas con iPhone (HEIC desde Safari) y revisar las pantallas a 360 px en un teléfono. Hasta entonces T2.6 queda sin marcar.
- **Opcional, sin hallazgo grave:** el `INSERT` de `erp_app` en `price_history` no está limitado por columna (también puede escribir `changed_at`); requiere una migración nueva.

## Estado al 2026-12-11

- **Diseño aprobado.** Cambiaron la propuesta: D2 (`restricted_sale` sin uso), D4 (el catálogo se cambia también desde la caja con un PIN), D10 (orden con ñ), D14 (se agrega UPC-E y la búsqueda por `sku` al escanear), D16 (cámara del teléfono, con la librería `barcode-detector`) y D21 (logo en esta fase).
- **Confirmado también:** historial de precios en su propia tabla (`price_history`), y con un PIN el catálogo general se cambia según los locales de quien lo ingresa, pero los precios por local solo en el local del dispositivo.
- **Correcciones de la fase 1, hechas:** cuenta requerida para gestionar el negocio (y para leer el equipo, las invitaciones y la auditoría), cookie `__Host-erp_at`, `Origin` antes de los límites y `pnpm audit:prod` en CI.
- Lo marcado **[Nuevo]** en el diseño no lo han revisado dba ni seguridad.

**Resultado:** el negocio carga sus categorías, productos y servicios, con códigos de barras (digitados, con lector o con la cámara), precios por local, historial de precios, fotos y su logo, y los encuentra en la web, también desde la caja con un PIN según el rol.

**Depende de:** la fase 1. Reglas: «Catalog» y «Domain rules that always apply» en [CLAUDE.md](../../CLAUDE.md). Modelo: «Fases 2 y 3» en [PRODUCT.md](../PRODUCT.md). Forma de trabajo y criterios comunes: [README.md](README.md).

## Decisiones (cerradas en T2.0)

| Tema | Decisión (2026-12-11) |
| ---- | --------------------- |
| Impuestos adicionales (decisión abierta 3) | Solo IVA 19 % o exento por ahora; resolverlo antes de vender en botillerías |
| Venta de alcohol (decisión abierta 4) | Columna `restricted_sale` creada ya, en `false` y sin uso; las reglas se deciden en T4.0 |
| Permisos | Dueño y administradores con todos los locales cambian el catálogo; el administrador limitado solo los precios de sus locales |
| Desde la caja con PIN | Sí, según los roles del cajero activo y el local del dispositivo. El logo y la gestión del negocio siguen con la cuenta. Riesgo aceptado (R10) |
| Permisos por rol | Todos ven el catálogo; el costo solo dueño, administrador y bodega; bodega no edita |
| Categorías | Un nivel y opcional |
| Nombre de servicios | Único por categoría y tipo, igual que los productos |
| Orden | Alfabético con la ñ en su lugar |
| Baja | Solo se desactivan |
| Balanza | Sin códigos de balanza: el peso o la cantidad se digita en la venta (fase 4) |
| Códigos | EAN-8, EAN-13, UPC-A y UPC-E; al escanear también se busca por `sku` |
| Lectura | Digitar, lector y cámara del teléfono con área de lectura amplia |
| Fotos | Una por ítem; imagen por defecto sin foto; la reemplazada se borra |
| Carga inicial | Sin Excel ni CSV por ahora |
| Logo del negocio | En esta fase, desde Ajustes (T2.8) |
| Historial de precios | Se guarda para la exportación a contabilidad de la fase 7 |

## Tareas

| Tarea | Depende de | Persona |
| ----- | ---------- | ------- |
| T2.0 Diseño de la fase | Fase 1 |  |
| T2.1 Reglas compartidas | T2.0 |  |
| T2.2 Tablas del catálogo y columnas nuevas | T2.0 |  |
| T2.3 Api de categorías, productos y servicios | T2.1, T2.2 |  |
| T2.4 Códigos de barras y precios por local | T2.3 |  |
| T2.5a Base de las imágenes (Garage y sharp) | T2.0 |  |
| T2.5b Fotos del catálogo | T2.3, T2.5a |  |
| T2.6a Pantallas base | T2.3, maquetas |  |
| T2.6b Códigos, cámara y precios por local | T2.4, T2.6a |  |
| T2.6c Fotos en pantalla | T2.5b, T2.6b |  |
| T2.7 Cierre de la fase | T2.6c, T2.8 |  |
| T2.8 Logo del negocio | T2.5b |  |

## Detalle

- [x] **T2.0 Diseño.** [docs/design/phase-2.md](../design/phase-2.md), **aprobado el 2026-12-11**: tablas, permisos, rutas, DTO y códigos de error, orden de las migraciones y las decisiones de arriba.
- [x] **T2.1 Reglas compartidas.** `isValidBarcode()` y `normalizeBarcode()` (EAN-8, EAN-13, UPC-A y UPC-E; D14), `splitTax()` y `splitDocumentTax()` (neto e impuesto desde el precio con IVA; se redondea una vez por documento, nunca por unidad), `effectivePrice()`, `parseQuantity()`/`formatQuantity()` (también las usará la caja para el peso digitado), `hasVisibleText()`, `canManageCatalog()`, `mediaOrigin()` movida desde la web, `NAME_KEY_UNICODE_VERSION`, acciones nuevas en `can()` y los contratos de la sección 7 del diseño (con `BusinessDto.logo` y `AuditEntryDto.actingStoreId`). **Sin** `parseScaleBarcode()` (D8).
  - Listo cuando: cobertura completa, con casos de dígito verificador y de redondeo.
- [x] **T2.2 Tablas.** Migraciones 0013 a 0019: `categories`, `catalog_items` (con `restricted_sale` en `false` y `sort_key` para el orden con ñ), `item_barcodes`, `store_prices`, `price_history` (solo inserción), `audit_log.acting_store_id` y `businesses.logo_key`. Producto: `sku`, `unit` (`unit`, `kg`, `l`), `min_stock`, `cost`, `tracks_expiry`. Servicio: duración, márgenes, `requires_deposit`. Dinero entero con `currency`; `tax_rate` 19 o 0; `price` nulo solo en servicios a cotizar (`CHECK`); pesos y volúmenes en gramos y mililitros. Códigos únicos por negocio.
  - Listo cuando: las restricciones y las políticas se prueban como `erp_app` con dos negocios, `erp_platform` no accede, el orden con ñ usa el índice con el cursor y `verify-database.sql` sigue limpio. dba revisa el SQL marcado [Nuevo].
- [x] **T2.3 Api del catálogo.** Crear, editar, desactivar, listar con búsqueda, orden con ñ y paginación. `*_NAME_TAKEN`; edición con `revision`; auditoría (con el cajero y el local del dispositivo si fue con PIN) e historial de precios. Las rutas que escriben quedan abiertas a un cajero activo según sus roles (excepciones en `account-routes.spec.ts`); `membershipStoreIds` en el contexto.
  - Listo cuando: pasan permisos (también con PIN), duplicados (mayúsculas, tildes y espacios; la ñ distinta de la n), orden con ñ sin saltos entre páginas y ediciones simultáneas.
- [x] **T2.4 Códigos y precios por local.** Varios códigos por producto (409 `BARCODE_TAKEN`); precio propio por local, que al quitarse vuelve al del catálogo, con su historial. Búsqueda por código que la caja usará en la fase 4: el código tal cual, su expansión UPC-E y por último el `sku` exacto (sin paso de balanza).
  - Listo cuando: dos altas simultáneas del mismo código dejan una sola, un administrador no cambia precios de un local ajeno y con un PIN solo cambia los del local del dispositivo.
- [x] **T2.5a Base de las imágenes.** Dependencias `sharp` y `@aws-sdk/client-s3`, segunda llave de Garage solo para el bucket público, variables `S3_*` de la api en `env.validation.ts`, `compose*.yaml` y `.env.example`, cliente S3, Garage en Testcontainers, `encodePhoto()` (sin EXIF, firma de bytes, límite de píxeles, plazo, semáforo), `mem_limit`, y sharp cargando en la imagen Alpine en `amd64` y `arm64`. No depende de las tablas.
  - Listo cuando: un archivo que no es imagen o excede los límites se rechaza, la copia no tiene EXIF y la llave de la api no escribe en el bucket privado.
- [x] **T2.5b Fotos del catálogo.** Rutas de imagen con cuerpo binario (`body: 'image'`), `PUT` y `DELETE` de la foto, límite `photos`, cabeceras de `media.` en Caddy y origen único de las URLs. La foto reemplazada o quitada se borra; la de un ítem desactivado se conserva. Actualizar la sección 6.4 del diseño de la fase 1 («JSON, salvo las rutas declaradas como imagen»).
  - Listo cuando: los controles corren antes de leer el cuerpo, la CSP muestra las fotos y no quedan objetos sobrantes en las carreras.
- [ ] **T2.6 Pantallas** (en tres pull requests: T2.6a categorías, lista y ficha; T2.6b códigos, cámara y precios por local; T2.6c fotos). Listado y ficha de productos y servicios, categorías, códigos (digitar, lector y **cámara del teléfono** con área de lectura amplia), precios por local, fotos con vista previa e **imagen por defecto**, «con PIN en <local>» en la auditoría, y `Permissions-Policy` con `camera=(self)`. Botones según roles, también con un cajero activo. Rutas y menú según permisos. El catálogo no depende de un módulo: lo usan caja, inventario y agenda. Librería de la cámara: `barcode-detector` (diseño, 12.1).
  - Listo cuando: el catálogo completo se administra desde la web, la cámara lee códigos en un iPhone y un Android, y estas pantallas no usan `lib/demo`. Los datos de ejemplo que otras pantallas aún usen se quitan en su fase.
  - Hecho: T2.6a, T2.6b y T2.6c en la rama `feat/t2-6-catalog-web`. Falta: probar la cámara en un iPhone y un Android reales.
- [x] **T2.7 Cierre.** Playwright (crear un producto con código y foto, fijar un precio de local, subir el logo), humo (subir y leer una imagen por `media.`, `Permissions-Policy`; no se crea en el VPS), revisión de código y auditoría de seguridad, con foco en la subida de archivos, la cámara, lo marcado [Nuevo] y el riesgo aceptado R10. Anotar que **los objetos de Garage no tienen respaldo** (ver [later.md](later.md)).
  - Listo cuando: todo en verde y sin hallazgos graves abiertos.
  - Hecho: `catalog.e2e.ts` en Playwright, humo con la llave de medios, la CSP con `'wasm-unsafe-eval'` y `Permissions-Policy`, y revisión de la api y de la web sin hallazgos graves abiertos. La carga del `.wasm` de la cámara bajo la CSP real no tiene prueba automática: la cubre la prueba en teléfonos.
- [x] **T2.8 Logo del negocio.** `PUT` y `DELETE` del logo con la tubería de las fotos, solo el dueño **con su cuenta** (`settings.manage`, `account: true`), auditoría `business.logo_changed`, `BusinessDto.logo` y sección «Logo» en `/ajustes` con vista previa e imagen por defecto. Lo usará el comprobante de T4.9.
  - Listo cuando: con un cajero activo responde 403 `ACCOUNT_REQUIRED`, el logo reemplazado se borra y subirlo no deja en conflicto el formulario de Ajustes.
  - Hecho: la api (rutas, auditoría y `BusinessDto.logo`) y la sección «Logo» en `/ajustes`.

## Fuera de esta fase

Stock y movimientos (fase 3); ventas, peso o cantidad digitados y uso del código en caja (fase 4); costo promedio por compras (fase 5); recursos que hacen cada servicio (fase 6); exportación a contabilidad con el historial de precios (fase 7); recetas de insumos (fase 8); reglas de venta restringida, impuestos adicionales, carga desde Excel, varias fotos, otros formatos de imagen y promociones (sin fecha).
