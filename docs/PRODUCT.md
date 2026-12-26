# ERP-Tiendas: definición del producto

ERP multi-negocio (SaaS) para pequeños comercios de Chile. Las reglas de negocio y las técnicas están en [CLAUDE.md](../CLAUDE.md); este documento resume el alcance y el modelo de datos. Si ambos se contradicen, hay que preguntar antes de programar.

## Para quién y con qué módulos

| Rubro | Módulos |
| ----- | ------- |
| Minimarket, almacén, botillería | Catálogo, inventario, caja |
| Salón de uñas, barbería, estudio de tatuajes, consulta | Catálogo, agenda, caja (inventario opcional) |
| Gimnasio, talleres | Agenda con clases y membresías, caja |

Cada negocio activa `inventory`, `pos` y `agenda` según lo que necesite. Clientes, compras, usuarios y reportes son módulos de apoyo.

## Quién administra qué

1. **Operador de la plataforma** (nosotros): crea cada negocio e invita a su primer dueño; puede suspenderlo o reactivarlo. No ve los datos del negocio.
2. **Dueño:** gestiona sus locales, módulos y empleados: los invita, les asigna roles y locales y los desactiva.
3. **Empleados:** entran con la invitación del dueño y hacen lo que permita su rol.

No hay registro público.

## Decisiones tomadas

| Fecha | Decisión |
| ----- | -------- |
| 2026-11-30 | El aislamiento entre negocios usa, además del filtro por `business_id`, **seguridad por filas (RLS)** en PostgreSQL |
| 2026-11-30 | **Los negocios los crea el operador** por invitación. El dueño gestiona después a sus empleados |
| 2026-11-30 | Hay un **registro de auditoría** de quién hizo cada cambio y quién lo autorizó |
| 2026-11-30 | El **segundo factor de autenticación** se omite por ahora: no forma parte de la fase 1 |
| 2026-11-30 | Se aprueba el [diseño de la fase 1](design/phase-1.md), decisiones D1 a D8: invitación con el negocio en el enlace; tablas cerradas por defecto; contraseña de 15 caracteres; sesión de 7 días sin uso y 30 como máximo; con PIN la caja usa solo los permisos del cajero; PIN de 4 a 6 dígitos con bloqueo tras 5 fallos; el negocio nace vacío; solo el dueño administra locales |
| 2026-11-30 | La ñ se distingue de la n; por ahora solo teléfonos chilenos |
| 2026-12-03 | **Gestionar el negocio exige la cuenta**: con un cajero activo (PIN), también si es el dueño, el negocio, los locales y los módulos solo se consultan; desde el 2026-12-09, el equipo, las invitaciones y la auditoría ni siquiera se consultan |
| 2026-12-11 | Se aprueba el [diseño de la fase 2](design/phase-2.md), decisiones D1 a D22: solo IVA (19 % o exento); columna de venta restringida creada sin uso; el catálogo lo cambian dueño y administradores con todos los locales, y el administrador limitado solo los precios de sus locales; **el catálogo también se cambia desde la caja con un PIN**, según los roles del cajero (riesgo aceptado; el logo y la gestión del negocio siguen con la cuenta); costo neto digitado, visible para dueño, administrador y bodega; **sin códigos de balanza**: el peso se digita en la venta; orden alfabético con la ñ en su lugar; códigos EAN-8, UPC-A y EAN-13 si cubren lo que se vende en Chile (en investigación); lectura por teclado, lector y **cámara del teléfono**; una foto por ítem con imagen por defecto; **logo del negocio en la fase 2**; historial de precios para la exportación a contabilidad de la fase 7 |

## Alcance rescatado del diseño anterior

| Funcionalidad | Qué incluye | Fase |
| ------------- | ----------- | ---- |
| Fiado | Límite por cliente, cuenta corriente solo de inserción, abonos, ajuste por devolución | 4 |
| Descuentos | Por línea de venta, con autorización de dueño o administrador mediante PIN | 4 |
| Señas | De una cita o de un trabajo; retenida, aplicada, devuelta o retenida por el negocio | 6 |
| Trabajos de varias sesiones | Agrupan citas de un mismo trabajo, con precio cotizado opcional | 6 |
| Vencimiento por lote | **Desde la fase 5 se guarda la fecha** por línea de recepción. Las alertas, el stock por lote y el consumo por vencimiento quedan para después | 5 (dato), posterior (uso) |

El resto del diseño anterior se descarta. Su texto queda solo en el historial de git y **no es una fuente de reglas**.

## Fuera de alcance o sin decidir

Ver «Open decisions» en `CLAUDE.md`. Entre ellas: boleta electrónica SII, caja sin conexión, pasarela de pago en línea, app de caja de escritorio y segundo factor de autenticación.

---

## Modelo de datos

### Convenciones

- Tablas en `snake_case` y plural; campos de API en `camelCase`.
- Toda tabla de un negocio tiene su política de RLS desde la migración que la crea (ver `CLAUDE.md`).
- Toda tabla de un negocio tiene `business_id`; las de un local, además `store_id`, con clave foránea compuesta `(business_id, store_id)`.
- Las referencias entre tablas de un negocio también incluyen `business_id`, para que no se pueda enlazar una fila de otro negocio.
- Montos: enteros en CLP, con `currency` en los documentos. Pesos y volúmenes: enteros en gramos o mililitros.
- Fechas y horas: `timestamptz`. Días de calendario: `date`, en la zona horaria del local.
- Los documentos copian nombres y precios del momento. Los movimientos (stock, caja, cuenta de cliente) solo se insertan.

Las columnas de las tablas de abajo son el punto de partida. Los tipos exactos se fijan en la migración de cada fase, que se revisa antes de aplicarla.

El inicio necesitaba cifras reales antes de esas fases, así que las migraciones 0020 a 0023 adelantan una versión mínima de `customers`, `customer_account_movements`, `sales`, `sale_lines`, `suppliers`, `stock_receipts`, `stock_receipt_lines`, `stock_levels` y `appointments`. La api solo puede leerlas y solo `dev:seed` las llena: la fase dueña de cada tabla agrega las columnas, restricciones y permisos de escritura que faltan con una migración nueva.

### Fase 1: acceso y negocios

| Tabla | Contenido principal |
| ----- | ------------------- |
| `users` | Cuenta global: correo, nombre, hash argon2id, correo verificado, activo, `is_platform_admin` |
| `sessions` | Usuario, familia de sesión, hash del refresh token, expiración, revocación, reemplazo |
| `one_time_tokens` | Recuperación de clave: usuario, hash, expiración, uso |
| `invitations` | Negocio, correo, roles, locales, hash del token, expiración, aceptada o revocada, quién invitó |
| `businesses` | Nombre, RUT, estado (activo o suspendido) |
| `stores` | Negocio, nombre, dirección, zona horaria, ajustes |
| `memberships` | Usuario, negocio, `roles[]`, `store_ids[]` (vacío = todos), activo |
| `member_pins` | Miembro, local, hash del PIN, intentos fallidos, bloqueo |
| `business_modules` | Negocio, módulo, activado, ajustes |
| `audit_log` | Solo inserción: negocio, local, fecha, quién, quién autorizó, acción, entidad, antes y después, motivo, id de la solicitud. Sin datos personales de clientes |

### Fases 2 y 3: catálogo e inventario

| Tabla | Contenido principal |
| ----- | ------------------- |
| `categories` | Nombre único por negocio; orden alfabético con la ñ (`sort_key`) |
| `catalog_items` | `kind` (producto o servicio), nombre, categoría, `price` (nulo solo en servicios a cotizar), `tax_rate` (19 o 0), activo, foto. Producto: `sku`, `unit`, `min_stock`, `cost`, `tracks_expiry`, `restricted_sale` (sin uso). Servicio: duración, márgenes antes y después, `requires_deposit` |
| `item_barcodes` | Código único por negocio |
| `store_prices` | Precio propio de un local |
| `price_history` | Solo inserción: precio, impuesto y costo del catálogo, y precios por local, con fecha y autor. Para la exportación a contabilidad (fase 7) |

Además, en la fase 2: `businesses.logo_key` (logo) y `audit_log.acting_store_id` (el cambio se hizo con un PIN en ese local).
| `stock_levels` | Negocio, local, producto, cantidad |
| `stock_movements` | Tipo, `delta`, `quantity_after`, `unit_cost`, documento de origen, autor. Preparada para agregar `lot_id` |

### Fase 4: caja, descuentos y fiado

| Tabla | Contenido principal |
| ----- | ------------------- |
| `registers`, `register_sessions` | Caja y turno: fondo, montos esperados y contados por método, motivo de la diferencia. Un turno abierto por caja y por cajero |
| `cash_movements` | Turno, entrada o salida, monto, motivo, documento de origen, autor |
| `sales` | `client_sale_id`, turno, cliente opcional, totales, redondeo, estado, tipo y folio de documento, `discount_authorized_by_id`, `discount_authorized_by_name` |
| `sale_lines` | Ítem y copia de nombre, precio, impuesto y costo; cantidad; `discount_amount` |
| `sale_payments` | Método (`cash`, `debit`, `credit`, `transfer`, `other`, `on_account`, `deposit`), monto, código de autorización |
| `sale_returns`, `sale_return_lines` | Turno actual, motivo, método de reembolso, líneas, cantidad, `restocked` |
| `customers` | Nombre (obligatorio), teléfono y RUT opcionales, correo, `credit_limit` (nulo = sin fiado) |
| `customer_account_movements` | Cliente, `charge` o `payment`, monto positivo, venta o devolución de origen, método y turno si es un abono, movimiento de caja, id idempotente, autor. El saldo se calcula |

Una anulación revierte el fiado con un movimiento nuevo. Su forma exacta (referencia al movimiento revertido y a la venta) se fija en la migración de la fase 4.

### Fase 5: compras y traslados

| Tabla | Contenido principal |
| ----- | ------------------- |
| `suppliers` | Nombre, RUT opcional |
| `stock_receipts` | Proveedor, local, número de factura o guía, confirmación |
| `stock_receipt_lines` | Producto, cantidad, costo neto unitario, **`expires_on`** (opcional) |
| `stock_transfers`, `stock_transfer_lines` | Origen, destino, enviado y recibido, diferencias |

### Fase 6: agenda, trabajos y señas

| Tabla | Contenido principal |
| ----- | ------------------- |
| `resources` | Local, tipo (persona, sala, equipo), miembro asociado |
| `resource_schedules`, `schedule_exceptions` | Horario semanal y excepciones |
| `service_resources` | Qué recursos hacen cada servicio |
| `appointments` | Local, servicio, recurso, cliente, inicio y fin, origen, estado, precio copiado o cotizado, `project_id`, `sale_id` |
| `appointment_projects` | Local, cliente, recurso (persona), título, `quoted_total` opcional, estado |
| `appointment_deposits` | `appointment_id` y/o `project_id` (al menos uno), monto, método, turno que la recibió, estado, venta donde se aplicó, movimientos de caja de entrada y devolución, motivo, id idempotente, autor |

### Fases posteriores

Reserva en línea y reportes (7); clases, membresías y consumo de insumos (8); lotes (`lot_id`, stock por lote y alertas) sin fase asignada.

---

## Pendiente de definir

Las decisiones abiertas están en «Open decisions» de `CLAUDE.md`. La que vence antes es el redondeo de abonos y señas en efectivo (antes de la fase 4). El segundo factor de autenticación quedó aplazado sin fecha.
