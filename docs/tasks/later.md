# Sin fecha y antes del despliegue

## Antes del primer despliegue con usuarios reales

No pertenece a ninguna fase, pero **bloquea la publicación**. No hace falta esperar a la fase 8.

| Pendiente | Detalle | Persona |
| --------- | ------- | ------- |
| Hallazgos de seguridad de la fase 1 | [phase-1.md](phase-1.md#hallazgos-abiertos-de-las-revisiones-2026-11-30). El primero de «Por decidir» es de severidad media |  |
| Respaldos fuera del VPS | Cifrados y autenticados. `pg_restore` corre como superusuario: restaurar solo copias de confianza. Probar una restauración |  |
| Respaldo de Garage | Las fotos y el logo (desde T2.5b y T2.8) y los PDF (desde T4.9) no se respaldan |  |
| Dependencias e imágenes | Despliegue por digest; auditar también lo que las `devDependencies` meten en la imagen de la web |  |
| `infra/scripts/deploy.sh` | No está escrito |  |
| `pnpm test:e2e` | `CLAUDE.md` lo pide en la lista previa al despliegue y no existe: crear el comando o corregir la lista |  |
| Secretos | Versionarlos cifrados con SOPS + age |  |
| Publicación de imágenes | Variable `VITE_APP_URL` en GitHub; la publicación solo corre en `main` y nunca se ha probado |  |
| Entorno real | VPS Linux, `arm64` con el stack completo, dominio con certificado, DNS de `s3.` y `media.` |  |
| Correo real | Proveedor SMTP con autenticación y TLS |  |
| Navegadores y accesibilidad | Safari, Firefox y lector de pantalla sin probar |  |
| Lista de claves comunes | La actual es propia y corta; elegir una fuente más amplia |  |
| Datos personales | Revisión legal (Ley 21.719) y política de retención; la de la auditoría es la decisión abierta 11 |  |

## Mantenimiento pendiente

Herramientas que el diseño de la fase 2 deja definidas pero sin fecha (ver [diseño de la fase 2](../design/phase-2.md), secciones 6.1 y 10.3).

| Pendiente | Cuándo | Detalle | Persona |
| --------- | ------ | ------- | ------- |
| `names:rekey` | **Antes de actualizar Node** si cambia `process.versions.unicode` (la prueba de `NAME_KEY_UNICODE_VERSION` falla) | Recalcula `name_key` de todas las tablas con nombres únicos: enumera los negocios con `erp_platform` y recalcula dentro de cada uno con `erp_app`. **Reporta** los choques (dos nombres que pasan a ser iguales) sin resolverlos. `sort_key` se recalcula sola |  |
| Barrido de imágenes huérfanas | Antes del primer despliegue con usuarios reales | Objetos del bucket público que ninguna fila nombra (`catalog_items.photo_key`, `businesses.logo_key`): quedan si la api cae entre subir y guardar, o si falla el borrado de una reemplazada. Las claves son aleatorias y no tienen datos del ítem. Borrar solo los que tengan más de un día, para no tocar una subida en curso; probarlo primero en modo de solo lectura |  |

La lista completa de comprobaciones es «Pre-deploy checklist» en [CLAUDE.md](../../CLAUDE.md).

## Funciones sin fecha

No se diseñan ni se crean tablas hasta que se decidan. El número es el de «Open decisions» en `CLAUDE.md`.

| Función | Estado |
| ------- | ------ |
| Boleta y factura electrónica SII (1) | Sin decidir: integración propia o proveedor |
| Caja sin conexión (2) | Sin decidir |
| Impuestos adicionales (3) y reglas de alcohol (4) | Sin decidir; importan para botillerías. Desde la fase 2: solo IVA 19 % o exento, y la columna `restricted_sale` existe en `false` y sin uso. Decidir antes de vender a botillerías (T4.0) |
| Planes y cobro del SaaS (5) | Sin decidir |
| Pasarela de pago en línea (6) | Fuera de alcance por ahora |
| App de caja de escritorio (7) | Sin decidir |
| Segundo factor de autenticación (8) | Aplazado; no se implementa hasta que se pida |
| Promociones | Fase posterior; incluir descuentos con fecha de término |
| Alertas de vencimiento, stock por lote y consumo por vencimiento | Fase posterior; la fecha se guarda desde la fase 5. El aviso podría sugerir una promoción para lo que está por vencer |
| Órdenes de compra a proveedores | Fase posterior |
| Puntos de fidelidad | Fuera de alcance por ahora. Requiere clientes y ventas (fase 4) y decidir cuánto se gana según el monto, si los puntos vencen y qué pasa al anular o devolver una venta |
| Caja de autoservicio | Fuera de alcance por ahora. Requiere la caja en uso (fase 4), pago con tarjeta integrado y control de robos |
| Gastos generales (arriendo, sueldos, cuentas) | Fuera de alcance por ahora. Mientras no existan, comparar ventas con compras no muestra la ganancia del negocio |
| WhatsApp y SMS | Sin proveedor |
| Observabilidad (Grafana, Loki, Prometheus) y escalado | Cuando haga falta («Future scaling reference») |
