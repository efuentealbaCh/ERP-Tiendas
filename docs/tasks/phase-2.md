# Fase 2: catálogo

**Estado: en diseño.** T2.0 está escrita como propuesta y **falta aprobarla**. No hay código ni migraciones de la fase 2.

## Punto de partida (pausa del 2026-12-01)

Para retomar, empieza aquí.

**Hecho:** el borrador del diseño, [docs/design/phase-2.md](../design/phase-2.md), con las revisiones de datos, seguridad y pantallas. El SQL de sus tablas se probó en un PostgreSQL 18.7 desechable (118 de 118 resultados esperados). No se probó con Jest ni desde la api, y sharp con Garage tampoco se ha probado. Lo demás sin verificar está en su sección 16.

**Integrar el borrador en `develop` no lo aprueba.** T2.0 queda sin marcar.

**Pasos, en orden:**

1. **Decidir D1 a D22** (sección 0 del diseño). Del D1 al D11 son de producto; del D12 al D22, técnicas. D4 y D18 son las que más condicionan la api, y D18 cambia la regla «solo JSON» del diseño de la fase 1.
2. **Decidir las cuatro correcciones de la fase 1** («Antes de la fase 2» en el diseño). Se recomienda hacerlas antes del catálogo, cada una en su rama. La más importante: hoy, quien conozca el PIN de un dueño puede crear otra cuenta de dueño.

   | Rama | Cambio |
   | ---- | ------ |
   | `fix/account-required-management` | Gestionar el negocio, el equipo y los locales exige la cuenta. Cambia el efecto de la regla D5 de la fase 1 **Aprobada y hecha (2026-12-03)** |
   | `fix/host-prefix-cookie` | Cookie de acceso con prefijo `__Host-`. **Aprobada y hecha (2026-12-03)**; las sesiones abiertas se renuevan solas |
   | `fix/origin-before-rate-limit` | Comprobar `Origin` antes de sumar al contador por IP. **Aprobada y hecha (2026-12-03)** |
   | `chore/dependency-audit-ci` | Auditoría de dependencias en CI. Aprobada y hecha el 2026-12-03 |

3. **Registrar la aprobación**, en un PR `docs/`: marcar el estado del diseño, actualizar `CLAUDE.md` y `docs/PRODUCT.md`, aplicar en este archivo los cambios de plan de la sección 13.1 del diseño, anotar en [later.md](later.md) `names:rekey` y el barrido de fotos huérfanas, y marcar T2.0.
4. **Empezar la ola 2:** T2.1 (reglas compartidas), T2.2 (tablas) y T2.5a (base de las fotos), en paralelo.

**Cambios de plan propuestos, aún sin aplicar a las tablas de abajo** (sección 13.1 del diseño):

- `parseScaleBarcode()` sale de T2.1 hasta tener una etiqueta real y el modelo de balanza (D8).
- T2.5 se divide: T2.5a (Garage, sharp y variables), que no depende de las tablas, y T2.5b (rutas de la foto), después de T2.3 y T2.5a. T2.6 depende de T2.5b para la foto.

Los casos de prueba de cada tarea están en la sección 13.2 del diseño, y los requisitos de seguridad, en la 15.

**Resultado:** el negocio carga sus categorías, productos y servicios, con códigos de barras, precios por local y fotos, y los encuentra en la web.

**Depende de:** la fase 1. Reglas: «Catalog» y «Domain rules that always apply» en [CLAUDE.md](../../CLAUDE.md). Modelo: «Fases 2 y 3» en [PRODUCT.md](../PRODUCT.md). Forma de trabajo y criterios comunes: [README.md](README.md).

## Antes de empezar

- Los [hallazgos abiertos de la fase 1](phase-1.md#hallazgos-abiertos-de-las-revisiones-2026-11-30) «Por decidir» no bloquean el catálogo, pero conviene resolverlos primero, en ramas `fix/`. El más serio: un cajero activo con el PIN de un dueño puede crear otra cuenta de dueño.
- De T1.1 quedó pendiente, **antes de usar nombres con datos reales:** rechazar nombres que se ven vacíos (braille en blanco, uso privado, tilde suelta) y recalcular `name_key` al cambiar la versión mayor de Node. Va en T2.1.

## Decisiones pendientes (se cierran en T2.0)

| Tema | Pregunta | Recomendación (no aprobada) |
| ---- | -------- | --------------------------- |
| Impuestos adicionales (decisión abierta 3) | ¿ILA y bebidas azucaradas? | Solo IVA 19 % o exento por ahora; resolverlo antes de vender en botillerías |
| Venta de alcohol (decisión abierta 4) | ¿Se marca el producto como `restrictedSale`? | Decidir antes de la fase 4 |
| Permisos | El catálogo es del negocio: ¿puede cambiarlo un administrador limitado a ciertos locales? | Dueño y administradores con todos los locales; el limitado solo cambia precios de sus locales |
| Permisos por rol | ¿Quién ve el catálogo y el costo? ¿`stock` edita productos? | Todos ven; el costo solo dueño, administrador y bodega |
| Categorías | ¿Subcategorías? ¿Obligatorias? ¿Cómo se comparan nombres sin categoría? | Un nivel y opcional |
| Nombre de servicios | ¿Único por categoría, como los productos, o en todo el negocio? `CLAUDE.md` es explícito solo para productos | Igual que los productos |
| Baja | ¿Se borran categorías e ítems? | Solo se desactivan |
| Balanza | ¿El código trae peso o precio? ¿Qué formato por local (`scaleBarcodeFormat`)? | **Hace falta una etiqueta real y el modelo de balanza** |
| Carga inicial | ¿Importar desde Excel o CSV? No está en la hoja de ruta | Evaluar después de la carga manual |
| Logo del negocio | `CLAUDE.md` lo menciona en el bucket público, sin fase | Hacerlo junto con las fotos (T2.5) |

## Tareas

| Tarea | Depende de | Persona |
| ----- | ---------- | ------- |
| T2.0 Diseño de la fase | Fase 1 |  |
| T2.1 Reglas compartidas | T2.0 |  |
| T2.2 Tablas del catálogo | T2.0 |  |
| T2.3 Api de categorías, productos y servicios | T2.1, T2.2 |  |
| T2.4 Códigos de barras y precios por local | T2.3 |  |
| T2.5 Fotos | T2.3 |  |
| T2.6 Pantallas | T2.3, T2.4 |  |
| T2.7 Cierre de la fase | T2.5, T2.6 |  |

## Orden y trabajo en paralelo

| Ola | En paralelo |
| --- | ----------- |
| 1 | T2.0 |
| 2 | T2.1 y T2.2 |
| 3 | T2.3 |
| 4 | T2.4 y T2.5 |
| 5 | T2.6 (puede avanzar por partes) |
| 6 | T2.7 |

## Detalle

- [ ] **T2.0 Diseño.** `docs/design/phase-2.md`: tablas, permisos, rutas, DTO y códigos de error en `@app/types`, orden de las migraciones y las decisiones de arriba.
  - Listo cuando: una persona lo aprueba antes de empezar T2.1 y T2.2.
- [ ] **T2.1 Reglas compartidas.** `isValidBarcode()` (EAN-8, EAN-13, UPC), `splitTax()` (neto e impuesto desde el precio con IVA; se redondea una vez por documento, nunca por unidad), `parseScaleBarcode()` (**requiere decisión** de formato; si no está, queda fuera sin bloquear el resto), acciones nuevas en `can()` y el rechazo de nombres que se ven vacíos.
  - Listo cuando: cobertura completa, con casos de dígito verificador y de redondeo.
- [ ] **T2.2 Tablas.** `categories`, `catalog_items` (`kind` producto o servicio), `item_barcodes` y `store_prices`. Producto: `sku`, `unit` (`unit`, `kg`, `l`), `min_stock`, `cost`, `tracks_expiry`. Servicio: duración, márgenes, `requires_deposit`. Dinero entero con `currency`; `tax_rate` 19 o 0; `price` nulo solo en servicios a cotizar (`CHECK`); pesos y volúmenes en gramos y mililitros. Códigos únicos por negocio.
  - Listo cuando: las restricciones y las políticas se prueban como `erp_app` con dos negocios, y `erp_platform` no accede.
- [ ] **T2.3 Api del catálogo.** Crear, editar, desactivar, listar con búsqueda y paginación. `*_NAME_TAKEN`; edición con `revision`; auditoría de cambios de precio.
  - Listo cuando: pasan permisos, duplicados (mayúsculas, tildes y espacios; la ñ distinta de la n) y ediciones simultáneas.
- [ ] **T2.4 Códigos y precios por local.** Varios códigos por producto (409 `BARCODE_TAKEN`); precio propio por local, que al quitarse vuelve al del catálogo. Búsqueda por código que la caja usará en la fase 4 (los de balanza se resuelven antes que los normales). Si se decide el formato, ajuste `scaleBarcodeFormat` del local.
  - Listo cuando: dos altas simultáneas del mismo código dejan una sola, y un administrador no cambia precios de un local ajeno.
- [ ] **T2.5 Fotos.** Primer uso de Garage desde la api: cliente S3, subida a través de la api (máximo 8 MB), recodificación con sharp a variantes WebP (sin EXIF, validando los bytes reales y limitando píxeles), clave aleatoria nueva por subida bajo `businesses/<businessId>/`, bucket público y `MEDIA_PUBLIC_URL`. Variables `S3_*` en `env.validation.ts`, `compose*.yaml` y `.env.example`. Decidir qué pasa con los objetos reemplazados. Comprobar que sharp cargue en la imagen Alpine (`allowBuilds`) en `amd64` y `arm64`.
  - Listo cuando: un archivo que no es imagen o excede los límites se rechaza, la copia pública no tiene EXIF y la CSP muestra las fotos.
- [ ] **T2.6 Pantallas.** Listado y ficha de productos y servicios, categorías, códigos, precios por local y fotos, con las rutas y el menú según módulos y permisos. El catálogo no depende de un módulo: lo usan caja, inventario y agenda.
  - Listo cuando: el catálogo completo se administra desde la web y estas pantallas no usan `lib/demo`. Los datos de ejemplo que otras pantallas aún usen se quitan en su fase.
- [ ] **T2.7 Cierre.** Playwright (crear un producto con código y foto), humo (subir y leer una imagen por `media.`; no se crea en el VPS), revisión de código y auditoría de seguridad, con foco en la subida de archivos. Anotar que **los objetos de Garage no tienen respaldo** (ver [later.md](later.md)).
  - Listo cuando: todo en verde y sin hallazgos graves abiertos.

## Fuera de esta fase

Stock y movimientos (fase 3), ventas y uso del código en caja (fase 4), costo promedio por compras (fase 5), recursos que hacen cada servicio (fase 6), recetas de insumos (fase 8) y promociones (sin fecha).
