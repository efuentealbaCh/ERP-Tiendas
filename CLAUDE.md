# CLAUDE.md - Guía de Proyecto & Contexto para IA

## 🎯 Visión General del Proyecto
Sistema ERP estructurado como un **monolito modular**, diseñado para optimizar las operaciones de pequeños locales comerciales (minimarkets, botillerías, barberías). El núcleo de la aplicación es un motor de inventariado robusto acoplado a módulos de ventas, gestión de clientes y un sistema integral de auditoría.

---

## 🛠️ Stack Tecnológico
* **Backend:** Node.js con NestJS (Monolito modular, TypeScript estricto).
* **Base de Datos:** PostgreSQL 15+.
* **ORM:** TypeORM (Patrón Data Mapper).
* **Caché y Colas:** Redis.
* **Infraestructura:** Docker y Docker Compose (PostgreSQL, Redis, Backend).
* **Frontend (Proyectado):** React, Tailwind CSS, shadcn/ui.

---

## 🏗️ Arquitectura y Estructura de Módulos

El backend sigue el patrón de **Monolito Modular** en NestJS:
* Cada dominio de negocio es un módulo aislado (`UsersModule`, `InventoryModule`, `SalesModule`, `ClientsModule`, `AuditModule`, etc.).
* La comunicación entre módulos se realiza **únicamente** a través de servicios exportados e inyección de dependencias limpia.
* No se permiten dependencias circulares ni accesos directos a repositorios de otros módulos.

### Negocio Único con Módulos Configurables (Feature Flags)
El sistema es **single-tenant**: cada instancia/BD sirve a un único negocio, pero ese negocio puede combinar rubros distintos (ej. una barbería que también vende productos con inventario). No se separan "mundos" por carpetas ni por base de datos — un mismo schema de Postgres sirve a todos los rubros:
* Las tablas núcleo (`users`, `clients`, `products`, `inventory_kardex`, `sales`, `audit_logs`) están siempre presentes y activas.
* Las tablas/módulos de vertical (ej. `appointments` para agenda de barbería) existen siempre en el código y el schema, pero se activan o no vía la tabla `business_modules` (feature flags manuales, no un "tipo de negocio" fijo).
* Un guard (`ModuleEnabledGuard` en `common/guards/`) valida contra `business_modules` antes de dar acceso a las rutas de un módulo no habilitado.
* El frontend arma menú/rutas según la intersección de (módulos habilitados del negocio) × (permisos del rol del usuario logueado) — así cada usuario ve solo lo que le corresponde, sin que existan sistemas visuales separados.

### Estructura de Directorios Proyectada
```text
ERP-Tiendas/
├── docker-compose.yml
├── .env.example
├── src/
│   ├── app.module.ts
│   ├── main.ts
│   ├── config/             # Configuración y variables de entorno
│   ├── common/             # Interceptores, filtros, decoradores, guards globales
│   │   ├── decorators/
│   │   ├── filters/
│   │   ├── guards/         # incl. ModuleEnabledGuard y AdminKeyGuard
│   │   └── interceptors/
│   └── modules/
│       ├── auth/           # Autenticación y roles
│       ├── users/          # Gestión de usuarios
│       ├── clients/        # Clientes (Individual / Empresa)
│       ├── categories/     # Categorías de productos
│       ├── products/       # Catálogo de productos
│       ├── inventory/      # Kardex inmutable y stock
│       ├── sales/          # Ventas y detalles de venta
│       ├── sale-returns/   # Cancelaciones y devoluciones (sale_returns)
│       ├── audit/          # Registro de auditoría (JSONB)
│       ├── appointments/   # Agenda/citas (vertical barbería, feature flag)
│       ├── cash-register/  # Caja: apertura, cierre, arqueo por turno
│       ├── purchases/      # Compras y proveedores (entradas de kardex con costo)
│       ├── business-config/# Gestión de business_modules (feature flags) y business_profile (marca)
│       └── admin/          # Panel protegido por AdminKeyGuard
```

---

## 🗄️ Diccionario de Datos Principal (PostgreSQL)

* **`roles`**: `id` (PK, UUID/Serial), `name` (VARCHAR), `description` (TEXT).
* **`users`**: `id` (PK, UUID/Serial), `username` (VARCHAR, Unique), `password_hash` (VARCHAR), `role_id` (FK -> roles), `created_at` (TIMESTAMP), `active` (BOOLEAN).
* **`clients`**: `id` (PK, UUID/Serial), `document_id` (VARCHAR, RUT/DNI, **nullable** — no se exige para un cliente informal de mostrador, solo para clientes tipo `'Empresa'` o cuando el negocio decida pedirlo), `name` (VARCHAR — nombre y apellido en un solo campo, sin separar; alcanza para identificar a alguien informalmente, no se necesita más estructura), `type` (VARCHAR: 'Individual' | 'Empresa'), `contact_info` (JSONB / TEXT), `phone` (VARCHAR, nullable — se saca de `contact_info` como columna propia porque la reserva online y los futuros recordatorios necesitan buscarlo/indexarlo, no solo guardarlo como texto libre), `credit_limit` (DECIMAL, nullable — `NULL` = fiado no habilitado para este cliente; un valor define el tope de deuda permitido).
* **`categories`**: `id` (PK, UUID/Serial), `name` (VARCHAR), `description` (TEXT).
* **`products`**: `id` (PK, UUID/Serial), `sku` (VARCHAR, Unique nullable — no todo producto se escanea), `barcode` (VARCHAR, nullable), `name` (VARCHAR), `description` (TEXT), `category_id` (FK -> categories), `price` (DECIMAL, precio por `unit_type`, **IVA incluido** — precio final al público, no neto; el desglose neto/IVA se retoma cuando se aborde boleta electrónica SII), `unit_type` (ENUM: 'UNIT' | 'KG' | 'LITER' — unidad de medida sobre la que aplica `price` y `quantity`), `sale_mode` (ENUM: 'BARCODE' | 'QUICK_ACCESS' — determina si el POS espera escaneo o muestra el alias directo), `quick_access_alias` (VARCHAR, nullable — pseudónimo/botón visible en POS cuando `sale_mode = 'QUICK_ACCESS'`), `min_stock_threshold` (DECIMAL, nullable — para alertas de stock bajo), `expiration_tracked` (BOOLEAN, default false — habilita control de vencimiento), `average_cost` (DECIMAL, default 0 — costo promedio ponderado vigente; ver nota de costeo más abajo), `is_active` (BOOLEAN).
* **`inventory_kardex`**: `id` (PK, UUID/Serial), `product_id` (FK -> products), `transaction_type` (ENUM: 'IN' | 'OUT' | 'ADJ'), `reference_type` (ENUM: 'SALE' | 'PURCHASE' | 'RETURN' | 'ADJUSTMENT' | 'ADMIN' — indica a qué entidad apunta `reference_id`, ya que es un campo polimórfico), `reference_id` (VARCHAR/UUID — apunta a la fila de **detalle** de origen, no al documento padre: `sale_details.id` para `'SALE'`, `purchase_receipt_details.id` para `'PURCHASE'` (no `purchase_order_details.id` — una orden puede recibirse en varios eventos), `sale_return_details.id` para `'RETURN'` — así cada movimiento es trazable a una línea de producto específica, no solo a la venta/compra completa), `quantity` (DECIMAL(10,3) — soporta productos por KG/LITER), `unit_cost` (DECIMAL), `created_at` (TIMESTAMP). *(Tabla Inmutable)*. La venta por alias rápido (`QUICK_ACCESS`) genera el mismo tipo de movimiento `OUT` que una venta escaneada — el kardex no distingue el método de captura.
* **`sales`**: `id` (PK, UUID/Serial), `client_id` (FK -> clients, nullable — venta sin cliente registrado / "cliente de mostrador"), `user_id` (FK -> users), `cash_shift_id` (FK -> cash_shifts, NOT NULL — toda venta requiere un turno de caja abierto), `payment_method` (ENUM: 'CASH' | 'CARD' | 'TRANSFER' | 'CREDIT' | 'OTHER' — un solo método por venta, sin pago mixto por ahora; `'CREDIT'` es venta a fiado, ver `client_credit_movements`), `amount_tendered` (DECIMAL, nullable — solo aplica si `payment_method = 'CASH'`; monto entregado por el cliente. El vuelto (`amount_tendered − total_amount`) se calcula al vuelo, no se almacena), `discount_authorized_by` (FK -> users, nullable — obligatorio si alguna `sale_detail` de esta venta tiene `discount_amount > 0`; el cajero opera la venta, pero un usuario con rol autorizado para descuentos debe quedar registrado aparte), `total_amount` (DECIMAL), `status` (ENUM: 'COMPLETED' | 'CANCELLED' | 'PENDING'), `created_at` (TIMESTAMP). *(Inmutable una vez `COMPLETED`: `total_amount` y `status` no se editan retroactivamente — una reversión total o parcial se registra en `sale_returns`, nunca pisando esta fila. `CANCELLED` solo aplica a una venta que nunca salió de `PENDING`.)*
* **`sale_details`**: `id` (PK, UUID/Serial), `sale_id` (FK -> sales), `product_id` (FK -> products, nullable), `service_id` (FK -> services, nullable — **exactamente uno** de `product_id`/`service_id` debe estar seteado, validado a nivel de servicio; una línea de servicio no genera movimiento de kardex, no tiene stock), `quantity` (DECIMAL(10,3)), `unit_price` (DECIMAL — snapshot del precio al momento de la venta, no cambia si luego cambia `products.price`/`services.default_price`), `discount_amount` (DECIMAL, default 0 — descuento aplicado a esta línea; requiere `sales.discount_authorized_by`), `subtotal` (DECIMAL — `quantity * unit_price − discount_amount`).
* **`sale_returns`**: `id` (PK, UUID/Serial), `sale_id` (FK -> sales), `cash_shift_id` (FK -> cash_shifts, NOT NULL — el turno **actual** donde se procesa la devolución, no el de la venta original), `user_id` (FK -> users, quien procesa la devolución), `reason` (TEXT, nullable), `refund_method` (ENUM: 'CASH' | 'CARD' | 'TRANSFER' | 'CREDIT_ADJUSTMENT' | 'OTHER' — puede diferir del `payment_method` de la venta original; `'CREDIT_ADJUSTMENT'` es para devolver un producto de una venta `CREDIT` — no mueve plata, genera un `client_credit_movements` tipo `PAYMENT` que reduce la deuda del cliente), `total_refund_amount` (DECIMAL), `created_at` (TIMESTAMP). *(Tabla Inmutable, igual que `sales`)*. Una anulación total es simplemente un `sale_return` que cubre el 100% de las líneas de la venta — no hay un mecanismo separado para "anular todo" vs "devolver parcial".
* **`sale_return_details`**: `id` (PK, UUID/Serial), `sale_return_id` (FK -> sale_returns), `sale_detail_id` (FK -> sale_details — línea original que se devuelve), `quantity_returned` (DECIMAL(10,3)), `restocked` (BOOLEAN — si `true`, genera un movimiento `IN` en el kardex; si `false` (ej. producto dañado/abierto), la devolución queda registrada pero el stock vendible no aumenta), `refund_amount` (DECIMAL).
* **`client_credit_movements`**: `id` (PK, UUID/Serial), `client_id` (FK -> clients), `type` (ENUM: 'CHARGE' | 'PAYMENT'), `amount` (DECIMAL), `sale_id` (FK -> sales, nullable — solo si `type = 'CHARGE'`, la venta `CREDIT` que generó la deuda), `sale_return_id` (FK -> sale_returns, nullable — solo si `type = 'PAYMENT'` y el origen es la devolución de una venta a fiado, no un pago real), `payment_method` (ENUM: 'CASH' | 'CARD' | 'TRANSFER' | 'OTHER', nullable — solo si `type = 'PAYMENT'` con origen en un pago real del cliente; `NULL` si el origen es `sale_return_id`), `cash_movement_id` (FK -> cash_movements, nullable — si el abono fue en efectivo recibido en caja, enlaza al movimiento de caja correspondiente para que el arqueo lo capture sin duplicar el registro), `user_id` (FK -> users), `created_at` (TIMESTAMP). *(Tabla Inmutable, Módulo `clients`)*. El saldo adeudado por un cliente se calcula dinámicamente como `Σ(CHARGE) − Σ(PAYMENT)`, nunca una columna de saldo que se sobreescribe — mismo principio que el kardex. Un `PAYMENT` real es un abono general a la cuenta corriente (no se asocia a una venta puntual); un `PAYMENT` originado en `sale_return_id` sí se asocia a la devolución que lo generó, ya que ahí sí hay una venta puntual de por medio.
* **`stock_adjustments`**: `id` (PK, UUID/Serial), `product_id` (FK -> products), `quantity_delta` (DECIMAL(10,3) — con signo: positivo suma stock, negativo resta), `reason` (TEXT, NOT NULL), `user_id` (FK -> users), `created_at` (TIMESTAMP). *(Tabla Inmutable, Módulo `inventory`)*. Genera el movimiento `ADJ` correspondiente en `inventory_kardex` (`reference_type = 'ADJUSTMENT'`, `reference_id = stock_adjustments.id`). Sin autorización especial de rol — cualquier usuario con acceso al módulo de inventario puede registrar un ajuste, solo queda registrado quién y por qué.
* **`audit_logs`**: `id` (PK, UUID/Serial), `table_name` (VARCHAR), `record_id` (VARCHAR), `action` (ENUM: 'INSERT' | 'UPDATE' | 'DELETE'), `old_data` (JSONB), `new_data` (JSONB), `user_id` (FK -> users, nullable), `timestamp` (TIMESTAMP). También se usa para registrar intentos de acceso al panel de administración (`table_name = 'admin_panel'`), éxito y fallo.
* **`business_modules`**: `id` (PK, UUID/Serial), `module_key` (VARCHAR, Unique — ej. `'appointments'`, `'purchases'` — módulos de vertical realmente opcionales; `inventory` y `cash_register` son core y **no** son toggleables, toda venta exige turno de caja abierto), `enabled` (BOOLEAN), `settings` (JSONB, nullable). Feature flags manuales del negocio, editables desde `business-config`.
* **`services`**: `id` (PK, UUID/Serial), `name` (VARCHAR), `description` (TEXT, nullable), `default_duration_minutes` (INT), `default_price` (DECIMAL, nullable — `NULL` para servicios de cotización a medida, ej. tatuaje por pieza), `requires_deposit` (BOOLEAN, default false), `is_active` (BOOLEAN). *(Módulo `appointments`)*.
* **`staff`**: `id` (PK, UUID/Serial), `user_id` (FK -> users, NOT NULL — cada profesional tiene su propia cuenta para ver/gestionar su agenda), `specialty` (VARCHAR, nullable — ej. "Tatuaje realista", "Corte clásico"), `is_active` (BOOLEAN). *(Módulo `appointments`)*.
* **`staff_schedules`**: `id` (PK, UUID/Serial), `staff_id` (FK -> staff), `day_of_week` (SMALLINT, 0-6), `start_time` (TIME), `end_time` (TIME). Disponibilidad semanal recurrente. *(Módulo `appointments`. Pendiente para más adelante: excepciones puntuales como vacaciones/feriados — no modelado aún, solo el horario recurrente.)*
* **`appointment_projects`**: `id` (PK, UUID/Serial), `client_id` (FK -> clients), `staff_id` (FK -> staff — se asume un único profesional por proyecto, el caso típico de una pieza de tatuaje trabajada por la misma persona en varias sesiones), `title` (VARCHAR — descripción del trabajo/pieza), `total_quoted_price` (DECIMAL, nullable), `status` (ENUM: 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED'), `created_at` (TIMESTAMP). Agrupa varias `appointments` que son sesiones de un mismo trabajo. *(Módulo `appointments`)*.
* **`appointments`**: `id` (PK, UUID/Serial), `client_id` (FK -> clients, NOT NULL), `staff_id` (FK -> staff, NOT NULL), `service_id` (FK -> services, NOT NULL), `project_id` (FK -> appointment_projects, nullable — solo si es una sesión de un trabajo multi-sesión), `scheduled_start` (TIMESTAMP), `scheduled_end` (TIMESTAMP — puede diferir de `services.default_duration_minutes`, ajustable por cita), `price_quoted` (DECIMAL, nullable — precio específico de esta cita si difiere de `services.default_price`), `status` (ENUM: 'SCHEDULED' | 'CONFIRMED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED' | 'NO_SHOW'), `source` (ENUM: 'STAFF' | 'PUBLIC_BOOKING', default `'STAFF'` — trazabilidad de si la agendó un empleado o el propio cliente desde la reserva online), `sale_id` (FK -> sales, nullable — la venta generada al cobrar; `NULL` hasta que el servicio se completa y se cobra), `notes` (TEXT, nullable), `created_at` (TIMESTAMP). *(Módulo `appointments`)*. No se permite solapar horario del mismo `staff_id` (constraint de exclusión por rango de tiempo a nivel de BD, ej. `EXCLUDE USING gist`, o validación de servicio equivalente).
* **`appointment_deposits`**: `id` (PK, UUID/Serial), `appointment_id` (FK -> appointments, nullable), `project_id` (FK -> appointment_projects, nullable — al menos uno de los dos debe estar seteado), `amount` (DECIMAL), `payment_method` (ENUM: 'CASH' | 'CARD' | 'TRANSFER' | 'OTHER'), `cash_movement_id` (FK -> cash_movements, nullable — si se pagó en efectivo desde la caja), `payment_transaction_id` (FK -> payment_transactions, nullable — si se pagó online vía Webpay/Mercado Pago, ej. una seña de reserva online), `status` (ENUM: 'HELD' | 'APPLIED' | 'FORFEITED' | 'REFUNDED'), `resolution_cash_movement_id` (FK -> cash_movements, nullable — solo si `status = 'REFUNDED'` y se devolvió en efectivo), `user_id` (FK -> users, quien la recibió), `created_at` (TIMESTAMP). *(Módulo `appointments`)*. A diferencia de los ledgers (kardex, cash_movements, client_credit_movements), acá **sí** hay una columna `status` mutable — es una entidad de una sola instancia con un ciclo de vida de pocas transiciones (como `cash_shifts.status`), no un historial de muchas filas que se agregan, así que no aplica el mismo patrón insert-only.
* **`payment_transactions`**: `id` (PK, UUID/Serial), `gateway` (ENUM: 'TRANSBANK_WEBPAY' | 'MERCADO_PAGO'), `reference_type` (ENUM: 'APPOINTMENT_DEPOSIT' | 'SALE' — hoy solo se usa para señas de reserva online; `'SALE'` queda listo para un futuro checkout online, sin diseño adicional todavía), `reference_id` (VARCHAR/UUID — `appointment_deposits.id` o `sales.id` según `reference_type`), `buy_order` (VARCHAR, Unique — identificador propio que se le pasa al gateway), `session_id` (VARCHAR, nullable), `external_token` (VARCHAR, nullable — token que entrega el gateway al iniciar, se usa para confirmar el resultado), `amount` (DECIMAL), `status` (ENUM: 'INITIATED' | 'AUTHORIZED' | 'FAILED' | 'REVERSED' | 'REFUNDED'), `authorization_code` (VARCHAR, nullable), `card_last_digits` (VARCHAR, nullable), `raw_response` (JSONB, nullable — respuesta cruda del gateway; Transbank y Mercado Pago tienen campos propios distintos — ej. `payment_type_code`/cuotas de Transbank — que no vale la pena normalizar en columnas separadas cuando cada proveedor los estructura distinto), `created_at` (TIMESTAMP), `updated_at` (TIMESTAMP). *(Módulo `appointments`, o un futuro `payments/` si crece)*. Igual que `appointment_deposits` y `cash_shifts`, es una entidad de una sola instancia con pocas transiciones de estado — no aplica el patrón ledger insert-only.
* **`business_profile`**: `id` (PK, UUID/Serial), `business_name` (VARCHAR), `legal_name` (VARCHAR, nullable — razón social, puede diferir del nombre comercial), `tax_id` (VARCHAR, nullable — RUT del negocio), `logo_path` (VARCHAR, nullable — ruta relativa dentro del volumen de Docker; `NULL` usa el logo por defecto embebido en el frontend, nunca un placeholder en BD), `primary_color` / `secondary_color` (VARCHAR, nullable — hex, ej. `'#1A73E8'`; el frontend los convierte a HSL para inyectarlos como variables CSS de shadcn/ui — `--primary`/`--secondary` — nunca se guardan pre-convertidos, hex es más simple de editar desde un `<input type="color">` en el panel), `address` (TEXT, nullable), `phone` (VARCHAR, nullable), `email` (VARCHAR, nullable), `updated_at` (TIMESTAMP). *(Módulo `business-config`, gestionable solo desde el panel de administración — regla 7)*. **Tabla singleton**: al ser single-tenant existe siempre exactamente una fila; no hay constraint de BD que lo fuerce, se garantiza a nivel de servicio (seed inicial en la primera migración + el servicio siempre hace upsert sobre esa única fila, nunca `INSERT` de una segunda).
* **`suppliers`**: `id` (PK, UUID/Serial), `name` (VARCHAR), `document_id` (VARCHAR, RUT/tax id), `contact_info` (JSONB / TEXT), `is_active` (BOOLEAN). *(Módulo `purchases`)*.
* **`purchase_orders`**: `id` (PK, UUID/Serial), `supplier_id` (FK -> suppliers), `user_id` (FK -> users), `status` (ENUM: 'PENDING' | 'PARTIALLY_RECEIVED' | 'RECEIVED' | 'CLOSED' | 'CANCELLED' — los tres primeros se derivan de comparar lo pedido contra lo recibido en `purchase_receipts`; `CLOSED` es una acción manual para dar por terminada una orden que quedó parcial y no va a completarse; `CANCELLED` solo aplica antes de cualquier recepción), `total_amount` (DECIMAL — monto cotizado al pedir), `created_at` (TIMESTAMP). *(Módulo `purchases`, Inmutable una vez creada — no se edita, se cancela o se recibe)*.
* **`purchase_order_details`**: `id` (PK, UUID/Serial), `purchase_order_id` (FK -> purchase_orders), `product_id` (FK -> products), `quantity` (DECIMAL(10,3) — cantidad pedida), `unit_cost` (DECIMAL — costo **cotizado** al pedir, puede diferir del costo real de la recepción), `subtotal` (DECIMAL). *(Módulo `purchases`)*.
* **`purchase_receipts`**: `id` (PK, UUID/Serial), `purchase_order_id` (FK -> purchase_orders, **nullable** — permite recepciones directas sin orden de compra previa, común en negocios chicos que compran de forma informal en la mayorista), `user_id` (FK -> users, quien recibe), `invoice_number` (VARCHAR, nullable — folio/guía del proveedor), `notes` (TEXT, nullable), `received_at` (TIMESTAMP). *(Tabla Inmutable, Módulo `purchases`)*. Una orden puede tener varias recepciones a lo largo del tiempo (entregas parciales).
* **`purchase_receipt_details`**: `id` (PK, UUID/Serial), `purchase_receipt_id` (FK -> purchase_receipts), `purchase_order_detail_id` (FK -> purchase_order_details, nullable — línea pedida a la que corresponde; `NULL` si la recepción no tiene orden previa), `product_id` (FK -> products, **requerido siempre** — cuando no hay `purchase_order_detail_id`, es la única forma de saber qué producto se recibió), `quantity_received` (DECIMAL(10,3)), `unit_cost` (DECIMAL — costo **real** de esta recepción; es el que alimenta el kardex y el costo promedio, no el cotizado), `expiration_date` (DATE, nullable — vencimiento de este lote específico; dos recepciones del mismo producto pueden vencer en fechas distintas, por eso vive acá y no en `products`). No hay restricción dura contra recibir más de lo pedido (solo alerta a nivel de servicio). *(Módulo `purchases`)*.
* **`supplier_account_movements`**: `id` (PK, UUID/Serial), `supplier_id` (FK -> suppliers), `type` (ENUM: 'CHARGE' | 'PAYMENT'), `amount` (DECIMAL), `purchase_receipt_id` (FK -> purchase_receipts, nullable — solo si `type = 'CHARGE'`, la recepción que generó la deuda), `payment_method` (ENUM: 'CASH' | 'CARD' | 'TRANSFER' | 'OTHER', nullable — solo si `type = 'PAYMENT'`), `cash_movement_id` (FK -> cash_movements, nullable — si se pagó en efectivo desde la caja), `user_id` (FK -> users), `created_at` (TIMESTAMP). *(Tabla Inmutable, Módulo `purchases`)*. Espejo de `client_credit_movements` en sentido inverso: lo que el negocio le debe a cada proveedor, calculado dinámicamente como `Σ(CHARGE) − Σ(PAYMENT)`. Un `CHARGE` se genera automáticamente al crear un `purchase_receipt`, por el monto real recibido (no el cotizado).
* **`cash_registers`**: `id` (PK, UUID/Serial), `name` (VARCHAR — ej. "Caja 1", "Caja mesón"), `is_active` (BOOLEAN). Identidad lógica de una caja física; el emparejamiento con un dispositivo real (PWA, lector de código de barras) es un tema de capa de aplicación/hardware a resolver más adelante, no de este modelo. *(Módulo `cash-register`)*.
* **`cash_shifts`**: `id` (PK, UUID/Serial), `cash_register_id` (FK -> cash_registers, NOT NULL), `user_id` (FK -> users), `opening_amount` (DECIMAL), `closing_amount` (DECIMAL, nullable), `expected_amount` (DECIMAL, nullable — solo efectivo: apertura + ventas CASH − devoluciones CASH + movimientos manuales de caja), `discrepancy_reason` (TEXT, nullable — obligatorio a nivel de servicio si `closing_amount ≠ expected_amount`), `status` (ENUM: 'OPEN' | 'CLOSED'), `opened_at` (TIMESTAMP), `closed_at` (TIMESTAMP, nullable). Restricción: a lo sumo un turno `OPEN` por `cash_register_id` a la vez (índice único parcial `WHERE status = 'OPEN'`) — pueden coexistir turnos abiertos en cajas distintas. *(Módulo `cash-register`)*.
* **`cash_movements`**: `id` (PK, UUID/Serial), `cash_shift_id` (FK -> cash_shifts), `type` (ENUM: 'IN' | 'OUT'), `amount` (DECIMAL), `reason` (TEXT, NOT NULL — obligatorio, es plata sin respaldo de una venta), `user_id` (FK -> users), `created_at` (TIMESTAMP). *(Tabla Inmutable, Módulo `cash-register`)*. Cubre retiros para vueltos, pagos a proveedor en efectivo desde la caja, retiros del dueño, etc. — cualquier movimiento de efectivo que no sea una venta o devolución.

> **Pendiente de definir:** el esquema de boleta electrónica (SII) requiere folios, CAF y estructura DTE, además del desglose neto/IVA (hoy `products.price` es un precio único con IVA incluido, sin columnas de impuesto) — se especifica todo junto cuando se aborde ese módulo, no antes. Turnos de empleados y multi-sucursal quedan fuera del alcance actual, a decidir en otra ronda.

---

## ⚙️ Reglas de Negocio & Principios Clave

1. **Inmutabilidad del Kardex de Inventario:**
   * El stock no se sobrescribe directamente en una columna estática.
   * La tabla `inventory_kardex` es estrictamente inmutable (solo `INSERT`, nunca `UPDATE` ni `DELETE`).
   * El stock actual disponible se calcula dinámicamente o mediante vistas/agregaciones del historial de movimientos.

2. **Transacciones ACID con `QueryRunner`:**
   * Cualquier proceso que involucre múltiples operaciones críticas (ej. registrar una venta, calcular subtotal y generar los movimientos correspondientes en `inventory_kardex`) debe ejecutarse dentro de una transacción con `QueryRunner` de TypeORM asegurando rollback completo en caso de falla.

3. **Auditoría Inteligente (Audit Logs):**
   * Los cambios y mutaciones sobre entidades críticas deben persistir automáticamente snapshots en `audit_logs` con formato `JSONB` (`old_data` y `new_data`), capturando el usuario responsable y marca de tiempo.

4. **Tipado Estricto y DTOs:**
   * Uso de TypeScript en modo estricto.
   * Todos los endpoints deben validar entrada mediante DTOs con `class-validator` y `class-transformer`.

5. **Módulos Configurables por Negocio (Feature Flags):**
   * El negocio es único por instancia (single-tenant), pero puede combinar rubros: cada módulo de vertical (agenda, caja, compras) se activa o no vía `business_modules`, nunca por un "tipo de negocio" fijo.
   * Todo módulo opcional está protegido por `ModuleEnabledGuard`: si `business_modules.enabled = false` para ese `module_key`, la ruta no responde aunque el usuario tenga el rol adecuado.

6. **Venta de Productos a Granel (`sale_mode = 'QUICK_ACCESS'`):**
   * Productos que no se escanean individualmente (ej. bolsas fraccionadas) se venden por `quick_access_alias` en el POS, ingresando cantidad o monto en la `unit_type` del producto (unidad, KG, litro).
   * Debe generar el mismo `sale_detail` + movimiento `OUT` en `inventory_kardex` que una venta escaneada — el método de captura en el POS nunca debe alterar la trazabilidad del stock.

7. **Panel de Administración Protegido:**
   * Acceso mediante una key única de operador (no vinculada a `roles`/`users`), definida en variable de entorno y comparada en tiempo constante — nunca en código ni versionada.
   * Alcance actual: gestión de `business_modules` y configuración general del negocio (no incluye acciones destructivas ni gestión de usuarios/roles).
   * Cada intento de acceso (éxito o fallo) se audita en `audit_logs`; la ruta debe tener rate limiting/lockout por ser una credencial única y no un password por usuario.

8. **Control de Stock y Concurrencia en Ventas:**
   * No se permite completar una venta si el stock calculado (agregación del kardex) no alcanza — stock negativo bloqueado estrictamente, no se completa la venta.
   * Para evitar sobreventa por condiciones de carrera (dos cajas vendiendo el mismo producto al mismo tiempo), la verificación de stock y la inserción del movimiento `OUT` deben ocurrir dentro de la misma transacción `QueryRunner`, tomando un lock a nivel de `product_id` (ej. `pg_advisory_xact_lock` sobre el hash del `product_id`) que serialice ventas concurrentes del mismo producto.

9. **Ciclo de Vida de una Venta:**
   * Una venta en estado `PENDING` no genera movimientos en `inventory_kardex` — es un estado transitorio ("carrito en progreso") sin efecto en inventario.
   * El movimiento `OUT` en el kardex y el descuento de stock se generan recién cuando la venta pasa a `COMPLETED`, dentro de la misma transacción que crea `sale_details`.
   * Toda venta requiere estar asociada a un `cash_shift_id` con turno abierto — no se puede vender sin caja abierta.
   * En ventas `CASH`, `amount_tendered` debe ser ≥ `total_amount` (no se puede dar vuelto negativo) — validado a nivel de servicio antes de completar la venta.
   * El saldo de efectivo actual de la caja (misma fórmula que `expected_amount` de la regla 12, evaluada en vivo) se muestra al cajero como referencia antes de cobrar en efectivo, pero **no bloquea** la venta — no se rastrean denominaciones/billetes, así que un bloqueo por monto total podría rechazar ventas válidas (problema de sencillo, no de plata total). La decisión de si hay vuelto suficiente queda en el cajero.

10. **Cancelación y Devolución de Ventas (`sale_returns`):**
    * No existe un mecanismo separado de "anular venta completa" — una anulación total es un `sale_return` cuyas `sale_return_details` cubren el 100% de las líneas y cantidades de la venta original. Devolución parcial y anulación total comparten el mismo modelo.
    * Una venta `COMPLETED` nunca vuelve a `CANCELLED` ni se edita su `total_amount`: toda reversión, total o parcial, se registra como una fila nueva en `sale_returns` (mismo principio de inmutabilidad que `inventory_kardex`). El monto neto de una venta se calcula dinámicamente como `sales.total_amount` menos la suma de `sale_returns.total_refund_amount` asociadas.
    * Una devolución puede procesarse en cualquier momento, incluso con el turno de caja original ya cerrado — se contabiliza contra el `cash_shift` **actual** (abierto al momento de la devolución), nunca modifica un turno ya cerrado.
    * El restock es una decisión manual por línea (`sale_return_details.restocked`): solo si es `true` se genera un movimiento `IN` en `inventory_kardex` (`reference_type = 'RETURN'`, `reference_id` = `sale_return_details.id`); si es `false`, la devolución queda registrada pero el producto no vuelve a stock vendible.
    * El `refund_method` es independiente del `payment_method` original de la venta — se puede reembolsar por un medio distinto al usado para pagar.
    * `sale_returns.total_refund_amount` debe validarse a nivel de servicio (no de constraint) contra la suma de `sale_return_details.refund_amount` de esa devolución.

11. **Recepción de Compras y Costeo de Inventario:**
    * Una `purchase_order` puede recibirse en varios eventos (`purchase_receipts`) a lo largo del tiempo — no es todo o nada. El estado `PENDING` / `PARTIALLY_RECEIVED` / `RECEIVED` es un campo **sincronizado por el servicio** (no puramente virtual, mismo criterio que `products.average_cost`): se recalcula comparando `SUM(purchase_receipt_details.quantity_received)` contra `purchase_order_details.quantity` por línea, dentro de la misma transacción que inserta cada `purchase_receipt`. `CLOSED` y `CANCELLED` son las únicas transiciones manuales.
    * El costo que alimenta el kardex y el costo promedio es siempre el **real** de la recepción (`purchase_receipt_details.unit_cost`), nunca el cotizado en la orden (`purchase_order_details.unit_cost`) — pueden diferir.
    * Se permite recibir más cantidad de la pedida en la orden; el sistema solo alerta, no bloquea (común en retail chico por redondeo de empaques o envíos de más del proveedor).
    * **Costeo por promedio ponderado:** a diferencia del stock (que se calcula 100% dinámicamente agregando el kardex, sin columnas cacheadas), el costo promedio es una excepción deliberada — el promedio ponderado es una operación secuencial/con estado (cada compra recalcula el promedio en base al promedio anterior), no una simple agregación SQL. Por eso `products.average_cost` es una columna cacheada que se actualiza dentro de la misma transacción que cada movimiento `IN`: `nuevo_promedio = (promedio_actual * stock_actual + cantidad_recibida * costo_real) / (stock_actual + cantidad_recibida)`. Los movimientos `OUT` (ventas, ajustes negativos) leen `products.average_cost` vigente como su `unit_cost` en el kardex, no lo recalculan.

12. **Cierre de Caja y Conciliación (`cash_shifts`):**
    * El negocio puede operar con varias cajas físicas en simultáneo (`cash_registers`); cada una tiene a lo sumo un turno `OPEN` a la vez, pero pueden coexistir turnos abiertos en cajas distintas. `sales.cash_shift_id` y `sale_returns.cash_shift_id` siempre apuntan al turno de la caja específica donde se procesó la operación, no a un turno global.
    * `expected_amount` considera **solo efectivo** — tarjeta y transferencia no se cuentan físicamente, se concilian aparte contra el procesador de pago. Fórmula: `opening_amount + Σ(sales.total_amount con payment_method = 'CASH') − Σ(sale_returns.total_refund_amount con refund_method = 'CASH') + Σ(cash_movements tipo 'IN') − Σ(cash_movements tipo 'OUT')`, todo acotado a ese `cash_shift_id`.
    * Cualquier movimiento de efectivo que no sea una venta o devolución (retiro para vueltos, pago a proveedor en efectivo, retiro del dueño) se registra en `cash_movements` — tabla inmutable, con `reason` obligatorio. Sin esto el arqueo nunca cuadra con la operación real del negocio.
    * Al cerrar el turno, si `closing_amount ≠ expected_amount`, `discrepancy_reason` es obligatorio a nivel de servicio (no hay constraint de BD que lo fuerce, se valida en el `CashRegisterService`).
    * *(Nota para más adelante, no modelado aún: emparejar `cash_registers` con un dispositivo físico real — PWA o lector de código de barras dedicado — es un tema de aplicación/hardware, no de este esquema.)*

13. **Descuentos:**
    * Un descuento (`sale_details.discount_amount`) puede aplicarlo cualquier cajero al operar la venta, pero requiere que `sales.discount_authorized_by` quede seteado con un usuario cuyo rol esté habilitado para autorizar descuentos (ej. "Gerente") — validado a nivel de servicio, no de constraint de BD.
    * `discount_authorized_by` es distinto de `sales.user_id`: el cajero sigue siendo quien opera la venta, el gerente solo autoriza (ej. con un PIN/login rápido), sin tener que hacerse cargo de toda la transacción.
    * *(Limitación conocida: `roles` hoy no tiene permisos granulares, así que "rol habilitado para autorizar descuentos" se valida por nombre de rol — ej. `role.name = 'Gerente'` — no por un sistema de permisos. Si en el futuro aparecen más acciones que necesiten este mismo tipo de autorización (devoluciones de monto alto, ajustes de stock, diferencias de caja), vale la pena evaluar permisos granulares por rol en vez de seguir hardcodeando nombres.)*

14. **Fiado / Crédito a Clientes (`client_credit_movements`):**
    * La identificación del cliente para efectos de deuda nunca depende de `document_id` (que es opcional) — todo el ledger referencia `clients.id`, el PK interno, no el RUT. Un cliente de fiado se puede dar de alta solo con nombre, igual que en un cuaderno de fiado tradicional.
    * Riesgo aceptado conscientemente: sin RUT, dos clientes distintos con el mismo nombre son indistinguibles para el cajero al buscar/crear el cliente (no es un problema de la BD, es un problema de UX al momento de buscar). Se mitiga con `contact_info` (teléfono) como dato adicional opcional para diferenciar, no con un campo obligatorio — mantener el alta de cliente simple pesa más que blindar contra homónimos, dado el tamaño de negocio.
    * Una venta con `payment_method = 'CREDIT'` solo se permite si `clients.credit_limit` no es `NULL` (fiado habilitado para ese cliente) y si `saldo_actual + total_amount` no supera `credit_limit` — bloqueo estricto, mismo criterio que el stock negativo.
    * Cada venta a crédito genera un `client_credit_movements` tipo `'CHARGE'` referenciando la venta; cada abono del cliente genera un `'PAYMENT'`, sin asociarse a una venta puntual (abono general a la cuenta corriente).
    * Si el cliente paga su deuda en efectivo, se genera también un `cash_movements` tipo `'IN'` (enlazado vía `cash_movement_id`) para que el arqueo de esa caja lo capture — no hace falta modificar la fórmula de `expected_amount` de la regla 12, ya cubre cualquier `cash_movements`.

15. **Cuentas por Pagar a Proveedores (`supplier_account_movements`):**
    * Al crear un `purchase_receipt`, se genera automáticamente un `supplier_account_movements` tipo `'CHARGE'` por `Σ(purchase_receipt_details.quantity_received * unit_cost)` de esa recepción — el costo real recibido, no el cotizado en la orden.
    * Un pago a proveedor genera un `'PAYMENT'`; si se paga en efectivo desde la caja, se enlaza a un `cash_movements` tipo `'OUT'` de la misma forma que el fiado de clientes, evitando registrar el egreso dos veces.
    * `purchase_receipts.purchase_order_id` es nullable para permitir recepciones sin orden de compra previa (compra informal); en ese caso `purchase_receipt_details.product_id` es obligatorio porque no hay `purchase_order_detail_id` del cual derivarlo.
    * `purchase_receipt_details.expiration_date` registra el vencimiento por lote — necesario para que el módulo de alertas de vencimiento funcione, ya que dos recepciones del mismo producto pueden vencer en fechas distintas.

16. **Marca del Negocio (`business_profile`):**
    * Es la identidad visual de la instancia (logo, nombre, colores) — no confundir con clientes de la tabla `clients`. Gestionable únicamente desde el panel de administración protegido (regla 7), dentro del alcance ya definido de "configuración general del negocio".
    * El logo se almacena como **archivo en un volumen Docker persistente** (no en BD); `business_profile.logo_path` solo guarda la ruta relativa. Validar en el servicio: tipo de archivo (PNG/JPG/SVG), tamaño máximo (ej. 2 MB).
    * Si `logo_path` es `NULL`, el frontend usa un logo por defecto embebido en el propio build — nunca un placeholder generado o almacenado en BD.
    * *(Pendiente de aplicar al scaffold: agregar un volumen nombrado en `docker-compose.yml` para persistir los archivos subidos, ya que el scaffold inicial del backend no lo contempló — se agrega cuando se implemente este módulo.)*
    * **Theming dinámico (frontend, React + Tailwind + shadcn/ui):** solo `primary_color`/`secondary_color` son personalizables — el resto de los tokens de shadcn/ui (`background`, `foreground`, `destructive`, `muted`, `border`, etc.) quedan fijos en el sistema de diseño, para no arriesgar contraste/legibilidad si un negocio elige mal sus colores. El endpoint que expone `business_profile` para pintar la marca (logo + colores) debe ser legible **antes de autenticarse** — la pantalla de login también necesita mostrar la marca del negocio — así que va con una protección más liviana que el resto de la API (sin datos sensibles, solo rate limiting), no detrás del guard normal de sesión.

17. **Agenda de Citas (`appointments`, módulo de vertical vía `business_modules`):**
    * Un `service` puede tener `default_price = NULL` (cotización a medida, ej. tatuaje) — en ese caso `appointments.price_quoted` es obligatorio antes de poder completar la cita.
    * Trabajos que abarcan varias sesiones se agrupan en `appointment_projects`; cada `appointment` individual referencia el proyecto vía `project_id` cuando corresponde. Se asume un único `staff_id` por proyecto.
    * La seña (`appointment_deposits`) es independiente de `sales` — no genera una venta al momento de pagarse, solo un `cash_movements` si fue en efectivo (mismo mecanismo de puente ya usado para fiado y pagos a proveedor). Al completarse el servicio y cobrarse, se genera recién ahí el `sales` correspondiente (con `service_id` en `sale_details`), y la seña pasa a `status = 'APPLIED'` referenciando esa venta.
    * Si el cliente no se presenta (`status = 'NO_SHOW'`), la seña asociada pasa a `'FORFEITED'` (el negocio se la queda, sin movimiento de caja adicional — la plata ya había entrado como `cash_movements` al recibirla) o `'REFUNDED'` (si se devuelve, genera un `cash_movements` de salida vía `resolution_cash_movement_id`) — cuál de las dos es política del negocio, no una regla fija del sistema.
    * `sale_details.service_id` no genera movimiento de `inventory_kardex` — los servicios no tienen stock. La validación "exactamente uno de `product_id`/`service_id`" es la única diferencia real de tratamiento entre una línea de producto y una de servicio dentro de una venta.
    * Un `staff` no puede tener dos citas con horario solapado — se valida con una restricción de exclusión por rango de tiempo (o su equivalente a nivel de servicio), mismo espíritu que el lock de concurrencia en ventas (regla 8), pero acá el recurso en conflicto es el tiempo del profesional, no el stock.
    * `appointments.client_id` es obligatorio (a diferencia de `sales.client_id`, que admite venta de mostrador) — reutiliza el mismo modelo simple de `clients` ya definido (nombre alcanza, `document_id` opcional).

18. **Reserva Online (autoservicio del cliente):**
    * Endpoint público (sin `AuthGuard` de empleados, protegido igual que el resto de rutas sensibles con rate limiting vía `@nestjs/throttler` para evitar spam/abuso) que expone disponibilidad real leyendo `staff_schedules` + `appointments` existentes — sin tablas nuevas, es una composición de lectura sobre lo ya modelado.
    * El cliente que reserva no inicia sesión (no es un `user`, nunca lo fue en este sistema) — se busca un `clients` existente por `phone`, o se crea uno nuevo con nombre + teléfono si no hay coincidencia. Mismo modelo simple ya usado para fiado, mismo riesgo aceptado de homónimos sin RUT.
    * Una cita creada así usa el mismo ciclo de vida (`status`) que una agendada por staff — se distingue solo por `source = 'PUBLIC_BOOKING'` para trazabilidad/reportes, no hay un estado especial de "solicitud pendiente".
    * La restricción de no-solape de horario (regla 17) protege igual a las reservas públicas — el slot queda tomado en el momento de crear la fila, no es una simple "solicitud" que alguien aprueba después.
    * Un servicio con `requires_deposit = true` **sí puede reservarse online** (la restricción que existía acá se levanta con la regla 19: la seña se cobra vía `payment_transactions`, no en efectivo). Mientras el pago no esté `AUTHORIZED`, la cita no se confirma como reservada — el slot no se toma con un pago pendiente.

19. **Pasarela de Pago Online (`payment_transactions`, Transbank Webpay / Mercado Pago):**
    * Flujo de dos pasos, no una sola llamada: (1) el sistema crea la transacción con el gateway (`buy_order`, `amount`, URL de retorno) y guarda la fila en `INITIATED` con el `external_token` que devuelve; (2) el cliente paga en el sitio del gateway y es redirigido de vuelta, momento en que el sistema confirma/"commitea" la transacción con ese token y recién ahí sabe si quedó `AUTHORIZED` o `FAILED`.
    * **Orden importa para no dejar slots fantasma**: para una seña de reserva online, `payment_transactions` se crea **antes** que la fila de `appointments` — la cita (y su `appointment_deposits`) solo se crea una vez que el pago confirma `AUTHORIZED`, en la misma transacción `QueryRunner`. Así nunca existe una cita "a medio confirmar" ocupando un horario.
    * Si el pago queda `FAILED`, no se crea ni la cita ni la seña — el cliente simplemente no logró reservar y el slot sigue disponible para otra persona.
    * `raw_response` (JSONB) guarda la respuesta cruda de cada gateway tal cual la entrega — Transbank y Mercado Pago no comparten estructura de campos (ej. código de tipo de pago, cuotas), y normalizar cada campo específico de cada proveedor en columnas propias no vale la pena todavía con un solo caso de uso (señas).
    * Las credenciales de cada gateway (API keys, código de comercio) van en variables de entorno, mismo criterio que la key del panel de administración (regla 7) — nunca en código ni versionadas.

---

## 💻 Comandos de Desarrollo y Referencia

### 1. Levantar Servicios con Docker
```bash
# Iniciar PostgreSQL y Redis en segundo plano
docker compose up -d

# Detener servicios
docker compose down

# Ver logs
docker compose logs -f
```

### 2. Inicialización y Ejecución de NestJS
```bash
# Instalar dependencias
npm install

# Modo desarrollo con recarga en vivo
npm run start:dev

# Compilar para producción
npm run build

# Ejecutar tests
npm run test
npm run test:e2e
```

### 3. Migraciones TypeORM
```bash
# Generar migración a partir de entidades
npm run typeorm migration:generate -- -n InitialMigration

# Ejecutar migraciones pendientes
npm run typeorm migration:run

# Revertir última migración
npm run typeorm migration:revert
```

---

## 🤖 Directrices para el Asistente IA (Instrucciones de Rol)

* **Rol:** Ingeniero de Software Principal.
* **Estilo de Código:** Limpio, modular, fuertemente tipado, con separación de responsabilidades y principios SOLID.
* **Respuestas:** Directas, prácticas y orientadas a la implementación; omitir explicaciones elementales a menos que sean solicitadas.
* **Seguridad y Validación:** Siempre incluir validaciones de esquemas (DTOs), manejo centralizado de errores y parametrización segura de consultas SQL.
