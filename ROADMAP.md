# ROADMAP — ERP-Tiendas

Lista de tareas de implementación, en orden recomendado. Para el "qué es y por qué" de cada cosa, ver `CLAUDE.md` (arquitectura, diccionario de datos, reglas de negocio) — acá solo se trackea *qué falta* y *en qué orden*.

Convención: cada módulo se marca hecho cuando tiene **backend probado con curl/tests + frontend conectado + code review pasado** — no antes. "Solo entidad" no cuenta como hecho.

---

## Estado actual (referencia rápida)

✅ **Terminado, probado de punta a punta:**
- Infraestructura: Docker dev/prod, Postgres, Redis, sistema de migraciones.
- Modelo de datos: 32 tablas migradas (falta migrar `branches`/`stock_transfers`/`stock_transfer_details`, recién documentadas).
- `categories` (backend + frontend* — *solo backend tiene UI vía Postgres directo, sin pantalla propia todavía).
- `products` (backend completo, sin pantalla propia todavía).
- `business-config` + `admin` (backend + frontend completo: pantalla de marca, presets, panel protegido).

⚠️ **Solo esqueleto** (entidad TypeORM, cero controller/service/lógica real, cero pantalla): `clients`, `inventory`, `sales`, `sale-returns`, `cash-register`, `purchases`, `appointments`.

🔶 **Backend completo, sin pantalla propia:**
- `users` + `roles` — CRUD completo (bcrypt 12 rounds, política de password, `passwordHash` nunca serializado vía `@Exclude`+`ClassSerializerInterceptor` global, username único con 409 legible, borrado lógico de usuarios vs. físico de roles con 409 si están en uso), con tests unitarios (`roles.service.spec.ts`, `users.service.spec.ts`) y e2e (`test/users.e2e-spec.ts`).
- `auth` — login/refresh/logout/me. Access token JWT (15 min) + refresh token rotativo (tabla `refresh_tokens`, hash SHA-256, **detección de reuso**: un token ya revocado presentado de nuevo invalida *todas* las sesiones del usuario), ambos en cookie `httpOnly`+`SameSite=Lax` (+`Secure` en producción); CSRF por doble-submit cookie (`csrf_token` no-httpOnly + header `X-CSRF-Token`, verificado por `AuthGuard` en rutas normales y por `CsrfGuard` standalone en `/auth/refresh`/`/auth/logout`, que no pasan por `AuthGuard`); mensaje de error idéntico para usuario inexistente/inactivo/password incorrecto (anti-enumeración); rate limiting propio en `/auth/login` (5/min). `@CurrentUser()` decorator. Tests unitarios (`auth.service.spec.ts`) y e2e (`test/auth.e2e-spec.ts`, cubre rotación + reuso + CSRF). Probado de punta a punta con curl real (cookies, rotación, reuso, CSRF) contra Postgres.

- `AuthGuard` ya aplicado a `UsersController`/`RolesController`/`ProductsController`/`CategoriesController` (los 4 controllers de empleado que existían) — probado con curl real: sin cookie → 401, con sesión válida → 200. Migración `SeedAdminUser` crea el primer usuario (`admin`/`ChangeMe123`, rol "Administrador") para no quedar sin forma de loguearse la primera vez — **cambiar ese password en el primer login real**.
- `RoleGuard` + `@RequireRole(...)` (mismo patrón que `ModuleEnabledGuard`) — `UsersController`/`RolesController` ahora exigen rol "Administrador" además de sesión válida (403 si estás logueado pero no sos admin); `products`/`categories` quedan abiertos a cualquier empleado logueado (decisión de negocio: gestión de catálogo no es admin-only). Probado con curl real (usuario "Cajero" → 403 en `/users`, 200 en `/products`) + e2e (`test/users.e2e-spec.ts`).

⚠️ **Pendiente:** login real del frontend (sigue usando `AdminKeyGate`), y el resto de la deuda técnica de abajo.

---

## 🔍 Deuda técnica detectada (code-review 11-sep-2026)

Corrida `code-review` de 11 agentes sobre todo el diff acumulado (no solo `users`/`roles`). Lo barato y directamente relacionado ya se corrigió en el momento (helper compartido `getPostgresErrorCode`, `products.remove()` pasado a soft-delete vía `isActive`, bug real de `email: ''` rechazado por el DTO de `business-profile`, bug real de `Object.assign` con propiedades `undefined` en `UpdateBusinessProfileDto` pisando la respuesta del PATCH, `app.set('trust proxy', 1)` para cuando Caddy haga de reverse proxy). Lo que queda pendiente, por fase:

- **Fase 0 (siguiente paso inmediato, ya con `auth` + `AuthGuard` + `RoleGuard` aplicados):**
  - `GET /admin/business-profile` está atrás de `AdminKeyGuard`, pero la regla 16 del `CLAUDE.md` exige que sea legible **antes** de autenticarse (la pantalla de login real la necesita para mostrar la marca). Hay que separar esa ruta del resto de `AdminController` (público + rate limit, sin `x-admin-key`).
  - Frontend: pantalla de login real + cliente HTTP con `credentials: 'include'` + header `X-CSRF-Token` en mutaciones (leyendo la cookie `csrf_token`) — reemplaza `AdminKeyGate` para el uso diario, que queda *solo* para `/admin`.
  - `AuditService` (ya global, ya usado por `AdminKeyGuard`) no se llama todavía desde las mutaciones reales (`setModuleEnabled`, `updateProfile`, `UsersService.create/update/remove`) pese a que la regla 3 lo exige para "entidades críticas" — evaluar si conviene un interceptor genérico en vez de llamadas manuales repetidas por servicio.
  - `moduleKey` en `PATCH /admin/business-modules/:moduleKey` no se valida contra las keys reales (`appointments`, `purchases`, …) — un typo crea una fila huérfana en silencio en vez de devolver 400.
- **Fase 1 (catálogo):** `CreateProductDto` no valida que `quickAccessAlias` venga seteado cuando `saleMode = 'QUICK_ACCESS'` (ni `sku`/`barcode` cuando `saleMode = 'BARCODE'`) — regla de negocio 6 sin enforcement, un producto así queda invendible por cualquier método de captura.
- **Fase 2 (núcleo operativo):**
  - La migración inicial no tiene el índice único parcial `WHERE status = 'OPEN'` en `cash_shifts` que la regla 12 exige — agregar esa migración *antes* de implementar apertura de turno, no después.
  - `sales`/`sale_details` ya tienen `client_id`/`product_id` nullable (para venta de mostrador y líneas de servicio) pero el invariante "exactamente uno de product_id/service_id" y "CREDIT requiere client_id" todavía no se valida en ningún lado — construirlo junto con `SalesService.create()`, no después.
- **Fase 5 (agenda):** el constraint de exclusión de horario (`EXCLUDE USING gist`, regla 17) no existe en la migración — agregarlo junto con la tabla `appointments` real, no confiar solo en validación de servicio.
- **Fase 6 (producción):** `VITE_API_URL` no se pasa como build-arg a `Dockerfile.caddy` — el build de producción del frontend quedaría apuntando a `localhost:3000`. Resolver al preparar el primer deploy real.
- **Frontend, sin fase asignada todavía (bugs reales, bajo impacto mientras `AdminKeyGate` sea el único gate):** `sessionStorage` sin try/catch (puede tirar toda la app en navegadores que lo bloquean), race condition entre el 401 y el propio error state de `BrandingSettings`, `contrast.ts` devuelve negro con confianza ante un hex inválido en vez de fallar, nombre de negocio solo-espacios no cae al fallback "ET". Revisar si siguen aplicando una vez que `AuthGuard`/login reemplace el uso diario de `AdminKeyGate`.
- **Deuda de arquitectura, sin apuro:** el CRUD de `categories`/`products`/`users`/`roles` repite el mismo esqueleto (`findOrFail` + 404) de forma independiente en cada servicio, con semánticas de `remove()` ya divergentes (hard-delete vs soft-delete) — considerar extraer una base compartida cuando haya 1-2 módulos más con el mismo patrón, no antes (prematuro con solo 4 casos).
- **Testing/documentación pendiente (regla del `CLAUDE.md`, sección Estándares de Calidad):** `business-config.service.ts` no tiene unit tests propios pese a manejar el lock de concurrencia del singleton; `AdminController`/`ProductsController` no tienen e2e del flujo feliz. Sumar al construir Swagger/CI en la infraestructura de calidad de Fase 0.

---

## Fase 0 — Fundamentos que bloquean todo lo demás

*(Antes de arrancar: ver sección "🏆 Estándares de Calidad" del `CLAUDE.md` — Auth se construye con esos estándares desde el día uno, no se agregan después.)*

- [x] **Auth real** (`src/modules/auth/`) — backend completo y probado; falta aplicarlo a rutas existentes + frontend (ver "Deuda técnica" arriba)
  - [x] Access token JWT (15 min) en cookie `httpOnly` + `Secure` (solo prod) + `SameSite=Lax` — nunca en `localStorage`
  - [x] Refresh token con rotación, guardado server-side (tabla `refresh_tokens`, hash SHA-256) — revocable en logout de verdad, con detección de reuso (revoca todas las sesiones del usuario si se reusa un token ya rotado)
  - [x] Protección CSRF en mutaciones (doble-submit cookie: `csrf_token` + header `X-CSRF-Token`)
  - [x] `AuthGuard` para rutas de empleados (distinto de `AdminKeyGuard`, que sigue siendo solo para el panel admin)
  - [x] Decorador `@CurrentUser()` para sacar el usuario logueado del request
  - [x] Rate limiting específico en el endpoint de login (5/min, fuerza bruta)
  - [x] Password policy mínima al crear/cambiar contraseña (ya en `CreateUserDto`)
  - [x] Tests unitarios (lógica de tokens/rotación) + e2e (login → request autenticado → refresh con rotación/reuso → logout)
  - [ ] Frontend: pantalla de login real (reemplaza el `AdminKeyGate` para el uso diario — ese guard queda *solo* para `/admin`)
  - [ ] Frontend: cliente HTTP que mande cookies automáticamente (`credentials: 'include'`) + header CSRF en mutaciones, sin manejar token a mano
- [ ] **Infraestructura de calidad** (aplica desde este punto en adelante, no solo a Auth)
  - [ ] Helmet en `main.ts`
  - [ ] `GET /health` (Postgres + Redis)
  - [ ] Logging estructurado (JSON)
  - [ ] Swagger/OpenAPI desde los DTOs/controllers existentes
  - [ ] GitHub Actions: lint + build + test (backend y frontend) en cada push/PR
- [x] CRUD de usuarios (hash de password con bcrypt, nunca texto plano) — backend
- [x] CRUD de `roles` (simple, ya existe la tabla) — backend
- [ ] **`users`**: Pantalla de gestión de usuarios (probablemente detrás de un rol tipo "Gerente"/"Admin") — frontend pendiente
- [ ] **`clients`** (backend + frontend)
  - [ ] CRUD simple (nombre alcanza, RUT opcional — regla 14)
  - [ ] Buscador por nombre/teléfono (para fiado y reserva online, más adelante)

## Fase 1 — Catálogo (completar lo que falta de pantalla)

- [ ] Pantalla de `categories` (lista + crear/editar) — backend ya listo
- [ ] Pantalla de `products` (lista + crear/editar, selector de categoría) — backend ya listo

## Fase 2 — El núcleo operativo (venta + inventario)

- [ ] **`inventory`** — servicio de kardex
  - [ ] Cálculo de stock disponible (agregación dinámica, regla 1)
  - [ ] Lock de concurrencia por `product_id` (`pg_advisory_xact_lock`, regla 8)
  - [ ] `stock_adjustments` (ajustes manuales, sin autorización especial — regla del hueco que encontramos)
- [ ] **`cash-register`**
  - [ ] Apertura de turno (`cash_shifts`, un `OPEN` por `cash_register_id` — regla 12)
  - [ ] `cash_movements` (retiros/ingresos manuales, motivo obligatorio)
  - [ ] Cierre de turno + arqueo (`expected_amount`, `discrepancy_reason`)
  - [ ] Frontend: pantalla de apertura/cierre de caja
- [ ] **`sales`** — el corazón del sistema
  - [ ] Crear venta `PENDING` → `COMPLETED` en transacción `QueryRunner` (regla 9)
  - [ ] Validación de stock negativo bloqueado (regla 8)
  - [ ] `amount_tendered`/vuelto para `CASH` (regla 9)
  - [ ] Descuentos con autorización de gerente (`discount_authorized_by` — regla 13)
  - [ ] Venta a fiado (`CREDIT`, `client_credit_movements` — regla 14)
  - [ ] Venta `QUICK_ACCESS` para productos a granel (regla 6)
  - [ ] Frontend: pantalla de venta/POS (carrito, cobro, selección de cliente)
- [ ] **`sale-returns`**
  - [ ] Anulación total y devolución parcial (mismo modelo — regla 10)
  - [ ] Decisión de restock por línea
  - [ ] Frontend: pantalla de devolución (buscar venta, elegir líneas)

## Fase 3 — Compras y proveedores

- [ ] **`purchases`**
  - [ ] CRUD de `suppliers`
  - [ ] `purchase_orders` + `purchase_order_details`
  - [ ] `purchase_receipts` + `purchase_receipt_details` (recepción parcial, costo real, `expiration_date` por lote — regla 11)
  - [ ] Costeo promedio ponderado (`products.average_cost`, actualizado en la misma transacción)
  - [ ] `supplier_account_movements` (cuentas por pagar, `CHARGE` automático al recibir — regla 15)
  - [ ] Frontend: pantallas de proveedores, órdenes de compra, recepción

## Fase 4 — Multi-sucursal

*(Documentado en `CLAUDE.md` regla 20, sin implementar todavía — decisión ya tomada: stock por sucursal con transferencias.)*

- [ ] Migración: tabla `branches` (con seed de "Sucursal Principal")
- [ ] Agregar `branch_id` a: `cash_registers`, `inventory_kardex`, `purchase_receipts`, `stock_adjustments`, `staff`
- [ ] `stock_transfers`/`stock_transfer_details` (traslados entre sucursales, par OUT/IN atómico)
- [ ] Frontend: selector de sucursal activa, pantalla de traslados

## Fase 5 — Vertical: Agenda (barbería / tatuadores)

*(Módulo opcional vía `business_modules` — regla 17-19.)*

- [ ] `services` + `staff` + `staff_schedules` (CRUD + disponibilidad semanal)
- [ ] `appointments` — agendar, no-solape de horario (constraint de exclusión — regla 17)
- [ ] `appointment_projects` (trabajos multi-sesión)
- [ ] `appointment_deposits` (señas, puente a `cash_movements`)
- [ ] `payment_transactions` — integración real Transbank Webpay / Mercado Pago (regla 19)
- [ ] Reserva online pública (endpoint sin auth, rate limited — regla 18)
- [ ] Frontend: calendario de citas, pantalla de reserva pública, cobro de seña

## Fase 6 — Producción real

- [ ] Crear la VPS (Oracle Cloud Free Tier u Hetzner, ver guía que ya quedó en el chat)
- [ ] Desplegar con `docker-compose.prod.yml` + `Dockerfile.caddy` contra un dominio real
- [ ] Verificar HTTPS/Let's Encrypt de verdad (no se pudo probar en local, solo se validó que el Caddyfile parsea y sirve bien)
- [ ] Subida de logo (`business_profile.logo_path`) — falta el volumen Docker nombrado en `docker-compose.prod.yml` (nota pendiente ya en `CLAUDE.md` regla 16)

## Fase 7 — Diferido a propósito (no bloquea nada de lo anterior)

- [ ] Boleta electrónica SII (folios, CAF, DTE — evaluar usar un proveedor certificado en vez de integrar directo, ver investigación en el chat)
- [ ] Turnos de empleados (dotación/horario del personal, distinto de la agenda de clientes)
- [ ] Permisos granulares por rol (hoy `discount_authorized_by` valida por *nombre* de rol hardcodeado — limitación conocida, regla 13)
- [ ] Reportes/analítica (excluido a propósito en la ronda de selección de módulos)
