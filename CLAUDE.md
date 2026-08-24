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
│       ├── audit/          # Registro de auditoría (JSONB)
│       ├── appointments/   # Agenda/citas (vertical barbería, feature flag)
│       ├── cash-register/  # Caja: apertura, cierre, arqueo por turno
│       ├── purchases/      # Compras y proveedores (entradas de kardex con costo)
│       ├── business-config/# Gestión de business_modules (feature flags)
│       └── admin/          # Panel protegido por AdminKeyGuard
```

---

## 🗄️ Diccionario de Datos Principal (PostgreSQL)

* **`roles`**: `id` (PK, UUID/Serial), `name` (VARCHAR), `description` (TEXT).
* **`users`**: `id` (PK, UUID/Serial), `username` (VARCHAR, Unique), `password_hash` (VARCHAR), `role_id` (FK -> roles), `created_at` (TIMESTAMP), `active` (BOOLEAN).
* **`clients`**: `id` (PK, UUID/Serial), `document_id` (VARCHAR, RUT/DNI), `name` (VARCHAR), `type` (VARCHAR: 'Individual' | 'Empresa'), `contact_info` (JSONB / TEXT).
* **`categories`**: `id` (PK, UUID/Serial), `name` (VARCHAR), `description` (TEXT).
* **`products`**: `id` (PK, UUID/Serial), `sku` (VARCHAR, Unique nullable — no todo producto se escanea), `barcode` (VARCHAR, nullable), `name` (VARCHAR), `description` (TEXT), `category_id` (FK -> categories), `price` (DECIMAL, precio por `unit_type`), `unit_type` (ENUM: 'UNIT' | 'KG' | 'LITER' — unidad de medida sobre la que aplica `price` y `quantity`), `sale_mode` (ENUM: 'BARCODE' | 'QUICK_ACCESS' — determina si el POS espera escaneo o muestra el alias directo), `quick_access_alias` (VARCHAR, nullable — pseudónimo/botón visible en POS cuando `sale_mode = 'QUICK_ACCESS'`), `min_stock_threshold` (DECIMAL, nullable — para alertas de stock bajo), `expiration_tracked` (BOOLEAN, default false — habilita control de vencimiento), `is_active` (BOOLEAN).
* **`inventory_kardex`**: `id` (PK, UUID/Serial), `product_id` (FK -> products), `transaction_type` (ENUM: 'IN' | 'OUT' | 'ADJ'), `quantity` (INT/DECIMAL — decimal para productos por KG/LITER), `unit_cost` (DECIMAL), `reference_id` (VARCHAR/UUID), `created_at` (TIMESTAMP). *(Tabla Inmutable)*. La venta por alias rápido (`QUICK_ACCESS`) genera el mismo tipo de movimiento `OUT` que una venta escaneada — el kardex no distingue el método de captura.
* **`sales`**: `id` (PK, UUID/Serial), `client_id` (FK -> clients), `user_id` (FK -> users), `total_amount` (DECIMAL), `status` (ENUM: 'COMPLETED' | 'CANCELLED' | 'PENDING'), `created_at` (TIMESTAMP).
* **`sale_details`**: `id` (PK, UUID/Serial), `sale_id` (FK -> sales), `product_id` (FK -> products), `quantity` (INT/DECIMAL), `unit_price` (DECIMAL), `subtotal` (DECIMAL).
* **`audit_logs`**: `id` (PK, UUID/Serial), `table_name` (VARCHAR), `record_id` (VARCHAR), `action` (ENUM: 'INSERT' | 'UPDATE' | 'DELETE'), `old_data` (JSONB), `new_data` (JSONB), `user_id` (FK -> users, nullable), `timestamp` (TIMESTAMP). También se usa para registrar intentos de acceso al panel de administración (`table_name = 'admin_panel'`), éxito y fallo.
* **`business_modules`**: `id` (PK, UUID/Serial), `module_key` (VARCHAR, Unique — ej. `'inventory'`, `'appointments'`, `'cash_register'`, `'purchases'`), `enabled` (BOOLEAN), `settings` (JSONB, nullable). Feature flags manuales del negocio, editables desde `business-config`.
* **`suppliers`**: `id` (PK, UUID/Serial), `name` (VARCHAR), `document_id` (VARCHAR, RUT/tax id), `contact_info` (JSONB / TEXT), `is_active` (BOOLEAN). *(Módulo `purchases`)*.
* **`purchase_orders`**: `id` (PK, UUID/Serial), `supplier_id` (FK -> suppliers), `user_id` (FK -> users), `status` (ENUM: 'PENDING' | 'RECEIVED' | 'CANCELLED'), `total_amount` (DECIMAL), `created_at` (TIMESTAMP). *(Módulo `purchases`)*.
* **`purchase_order_details`**: `id` (PK, UUID/Serial), `purchase_order_id` (FK -> purchase_orders), `product_id` (FK -> products), `quantity` (INT/DECIMAL), `unit_cost` (DECIMAL), `subtotal` (DECIMAL). Al recibirse (`RECEIVED`) genera movimientos `IN` en `inventory_kardex` con costo real. *(Módulo `purchases`)*.
* **`cash_shifts`**: `id` (PK, UUID/Serial), `user_id` (FK -> users), `opening_amount` (DECIMAL), `closing_amount` (DECIMAL, nullable), `expected_amount` (DECIMAL, nullable — calculado de ventas del turno), `status` (ENUM: 'OPEN' | 'CLOSED'), `opened_at` (TIMESTAMP), `closed_at` (TIMESTAMP, nullable). *(Módulo `cash-register`)*.

> **Pendiente de definir:** el esquema de boleta electrónica (SII) requiere folios, CAF y estructura DTE — se especifica cuando se aborde ese módulo, no antes. Turnos de empleados y multi-sucursal quedan fuera del alcance actual, a decidir en otra ronda.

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
