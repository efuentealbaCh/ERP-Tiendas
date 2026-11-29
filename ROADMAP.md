# ROADMAP — ERP-Tiendas

Lista de tareas de implementación, en orden recomendado. Para el "qué es y por qué" de cada cosa, ver `CLAUDE.md` (arquitectura, diccionario de datos, reglas de negocio) — acá solo se trackea _qué falta_ y _en qué orden_.

Convención: cada módulo se marca hecho cuando tiene **backend probado con curl/tests + frontend conectado + code review pasado** — no antes. "Solo entidad" no cuenta como hecho.

---

## Estado actual (referencia rápida)

**Próximo paso:** `clients` (backend + frontend) — es lo único que le falta a Fase 0. Todo el detalle de lo ya hecho vive en el checklist de cada fase más abajo (única fuente de verdad, evita repetir infra acá).

| Módulo                                                                | Backend      | Frontend               | Notas                                                                            |
| --------------------------------------------------------------------- | ------------ | ---------------------- | -------------------------------------------------------------------------------- |
| Infra (Docker, Postgres, Redis, migraciones)                          | ✅           | —                      | 32 tablas migradas (falta `branches`/`stock_transfers`/`stock_transfer_details`) |
| `auth` (login/refresh/logout/me, JWT+cookie httpOnly, CSRF, rotación) | ✅           | ✅                     | ver Fase 0                                                                       |
| `users` + `roles` (CRUD, `AuthGuard`+`RoleGuard`)                     | ✅           | ✅                     | pantalla de gestión, admin-only, incl. borrado permanente (`DELETE /users/:id/permanent`) |
| `business-config` + `admin` (marca, feature flags)                    | ✅           | ✅                     | panel protegido por `AdminKeyGuard`                                              |
| `categories`                                                          | ✅           | ⚠️ sin pantalla propia | Fase 1                                                                           |
| `products`                                                            | ✅           | ⚠️ sin pantalla propia | Fase 1                                                                           |
| `clients`                                                             | ❌ esqueleto | ❌                     | **próximo**                                                                      |
| `inventory`, `sales`, `sale-returns`, `cash-register`                 | ❌ esqueleto | ❌                     | Fase 2                                                                           |
| `purchases`                                                           | ❌ esqueleto | ❌                     | Fase 3                                                                           |
| `appointments`                                                        | ❌ esqueleto | ❌                     | Fase 5                                                                           |
| Infraestructura de calidad (Helmet, health, logging, Swagger, CI)     | ✅           | ✅ (lint+build en CI)  | ver Fase 0                                                                       |

---

## 🔍 Deuda técnica detectada (code-review, por fase)

Dos rondas de `code-review` (11-sep sobre `users`/`roles`/`auth`, 14-sep sobre infra de calidad + login/gestión de usuarios del frontend) — lo barato y directamente relacionado ya se corrigió en el momento en cada ronda (ver commits/historial de chat para el detalle de cada fix). Lo que queda pendiente, agrupado por la fase donde hay que resolverlo:

- **Fase 0 (antes de dar `clients` por terminado, o de tocar `AdminController` de nuevo):**
  - `GET /admin/business-profile` sigue atrás de `AdminKeyGuard`, pero la regla 16 del `CLAUDE.md` exige que sea legible **antes** de autenticarse (la pantalla de login la necesita para mostrar la marca). Nada la usa desde `LoginPage.tsx` todavía, así que no rompe nada hoy — pero hay que separarla del resto de `AdminController` (público + rate limit, sin `x-admin-key`) antes de conectar la marca al login.
  - `AuditService` (ya global) no se llama todavía desde las mutaciones reales (`setModuleEnabled`, `updateProfile`, `UsersService.create/update/remove/hardDelete`) pese a que la regla 3 lo exige para "entidades críticas" — evaluar un interceptor genérico en vez de llamadas manuales repetidas por servicio. Prioridad alta para `hardDelete` en particular: es la única mutación de `users` que borra datos de verdad, sin auditoría hoy no queda registro de quién eliminó a quién.
  - `moduleKey` en `PATCH /admin/business-modules/:moduleKey` no se valida contra las keys reales — un typo crea una fila huérfana en silencio en vez de 400.
  - `products.service.ts`/`categories.service.ts` no usan el helper compartido `getPostgresErrorCode` (a diferencia de `users`/`roles`/`business-config`) — un `sku` duplicado o borrar una categoría con productos asociados hoy dan 500 genérico en vez de 409 legible.
  - `CategoriesService.remove()` sigue siendo hard-delete (sin `isActive`, a diferencia de `products`) — inconsistente con el patrón ya establecido.
  - `RedisHealthIndicator` abre una conexión TCP nueva en cada chequeo de `/health` en vez de reusar un cliente — aceptable mientras no haya wiring real de caché en el resto de la app, revisar si `/health` empieza a pollearse muy seguido.
  - `AuthGuard` setea `request.user` _antes_ de validar CSRF — si CSRF falla, la request ya mutó `request.user` aunque se rechace después. Sin explotación real hoy, pero gotcha para quien agregue un interceptor entre `AuthGuard` y el handler.
  - `tryRefresh()` del frontend no manda header CSRF si la cookie `csrf_token` específicamente no está (aunque `refresh_token` sí) — cae en un logout silencioso innecesario en ese escenario borde.
  - `@RequireRole(...)` a nivel de clase en `UsersController`/`RolesController`: `Reflector.getAllAndOverride` hace que un futuro decorador a nivel de método _reemplace_ (no sume) el de la clase — documentado para quien extienda esto.
  - `business-config.service.ts` no tiene unit tests propios pese a manejar el lock de concurrencia del singleton; `AdminController`/`ProductsController` no tienen e2e del flujo feliz (regla de "Estándares de Calidad": todo módulo con endpoints reales necesita uno).
- **Fase 1 (catálogo):** `CreateProductDto` no valida que `quickAccessAlias` venga seteado cuando `saleMode = 'QUICK_ACCESS'` (ni `sku`/`barcode` cuando `saleMode = 'BARCODE'`) — regla de negocio 6 sin enforcement, un producto así queda invendible por cualquier método de captura.
- **Fase 2 (núcleo operativo):**
  - La migración inicial no tiene el índice único parcial `WHERE status = 'OPEN'` en `cash_shifts` que la regla 12 exige — agregar esa migración _antes_ de implementar apertura de turno, no después.
  - `sales`/`sale_details` ya tienen `client_id`/`product_id` nullable (para venta de mostrador y líneas de servicio) pero el invariante "exactamente uno de product_id/service_id" y "CREDIT requiere client_id" todavía no se valida en ningún lado — construirlo junto con `SalesService.create()`, no después.
- **Fase 5 (agenda):** el constraint de exclusión de horario (`EXCLUDE USING gist`, regla 17) no existe en la migración — agregarlo junto con la tabla `appointments` real, no confiar solo en validación de servicio.
- **Fase 6 (producción):** `VITE_API_URL` no se pasa como build-arg a `Dockerfile.caddy` — el build de producción del frontend quedaría apuntando a `localhost:3000`. Resolver al preparar el primer deploy real.
- **Frontend, sin fase asignada (bugs reales en `BrandingSettings`/`AdminKeyGate`, bajo impacto mientras ese sistema quede solo para `/admin/branding`):** `sessionStorage` sin try/catch (puede tirar toda la app en navegadores que lo bloquean), `contrast.ts` devuelve negro con confianza ante un hex inválido en vez de fallar, nombre de negocio solo-espacios no cae al fallback "ET".
- **Deuda de arquitectura, sin apuro:** el CRUD de `categories`/`products`/`users`/`roles` repite el mismo esqueleto (`findOrFail` + 404) de forma independiente en cada servicio, con semánticas de `remove()` ya divergentes (hard-delete vs soft-delete) — considerar extraer una base compartida cuando haya 1-2 módulos más con el mismo patrón (`clients` sería el 5°), no antes.

---

## Fase 0 — Fundamentos que bloquean todo lo demás

_(Antes de arrancar: ver sección "🏆 Estándares de Calidad" del `CLAUDE.md` — Auth se construye con esos estándares desde el día uno, no se agregan después.)_

- [x] **Auth real** (`src/modules/auth/`) — backend completo, aplicado a rutas existentes, y frontend conectado
  - [x] Access token JWT (15 min) en cookie `httpOnly` + `Secure` (solo prod) + `SameSite=Lax` — nunca en `localStorage`
  - [x] Refresh token con rotación, guardado server-side (tabla `refresh_tokens`, hash SHA-256) — revocable en logout de verdad, con detección de reuso (revoca todas las sesiones del usuario si se reusa un token ya rotado)
  - [x] Protección CSRF en mutaciones (doble-submit cookie: `csrf_token` + header `X-CSRF-Token`)
  - [x] `AuthGuard` para rutas de empleados (distinto de `AdminKeyGuard`, que sigue siendo solo para el panel admin)
  - [x] Decorador `@CurrentUser()` para sacar el usuario logueado del request
  - [x] Rate limiting específico en el endpoint de login (5/min, fuerza bruta)
  - [x] Password policy mínima al crear/cambiar contraseña (ya en `CreateUserDto`)
  - [x] Tests unitarios (lógica de tokens/rotación) + e2e (login → request autenticado → refresh con rotación/reuso → logout)
  - [x] Frontend: pantalla de login real (reemplaza el `AdminKeyGate` para el uso diario — ese guard queda _solo_ para `/admin/branding`)
  - [x] Frontend: cliente HTTP que mande cookies automáticamente (`credentials: 'include'`) + header CSRF en mutaciones, con refresh silencioso ante 401, sin manejar token a mano
- [x] **Infraestructura de calidad** (aplica desde este punto en adelante, no solo a Auth)
  - [x] Helmet en `main.ts` — CSP con `'unsafe-inline'` en script/style-src (necesario para que renderice Swagger UI; sin contenido HTML de usuario en el resto de la API, riesgo real bajo). Verificado con curl real (headers presentes).
  - [x] `GET /health` (Postgres vía `@nestjs/terminus`'s `TypeOrmHealthIndicator` + Redis vía `RedisHealthIndicator` custom, `@keyv/redis`/`@redis/client` — no hay wiring de caché real en el resto de la app todavía, esas dependencias siguen sin usarse fuera de este health check). Sin guard — lo consultan balanceadores/monitores externos, no expone datos sensibles. Verificado apagando Redis de verdad (503 correcto) y prendiéndolo de nuevo (200).
  - [x] Logging estructurado (JSON) vía `nestjs-pino` — pretty-print solo en dev (`pino-pretty`, devDependency), JSON crudo en producción. Redacta `cookie`/`set-cookie`/`x-admin-key`/`password` en los logs (los tokens de auth son `httpOnly`, no debían quedar legibles en un log de todas formas). Silenciado bajo Jest (`JEST_WORKER_ID`) para no inundar la salida de tests. Verificado con curl real (redacción confirmada en los logs).
  - [x] Swagger/OpenAPI en `/docs` vía `@nestjs/swagger` + el plugin de compilación (`nest-cli.json`) — infiere los schemas desde los DTOs existentes (incluye reglas de `class-validator`, ej. `minLength`) sin decorar cada campo a mano. `@ApiTags` por controller. Documenta la cookie `access_token` como esquema de auth real (no un Bearer token inexistente). Verificado: 14 rutas documentadas, `/docs-json` válido.
  - [x] GitHub Actions (`.github/workflows/ci.yml`): job `backend` (lint+build+migraciones+test+test:e2e contra Postgres/Redis reales como service containers) + job `frontend` (lint+build) en cada push/PR a `main`. **Simulado localmente de punta a punta** (BD nueva vacía, variables de entorno sin `.env`, mismo orden de pasos) antes de confiar en la sintaxis del YAML — no se pudo correr el workflow real de GitHub sin pushear.
  - Paquetes bajados de versión para evitar el mismo problema ESM/CJS que ya había aparecido con `@nestjs/jwt`: `@nestjs/terminus@11.1.1` (no 12.x), `@nestjs/swagger@11.4.7` (no 12.x) — las versiones más nuevas de ambos son ESM puro y rompen Jest/ts-jest.
- [x] CRUD de usuarios (hash de password con bcrypt, nunca texto plano) — backend
- [x] CRUD de `roles` (simple, ya existe la tabla) — backend
- [x] **`users`**: Pantalla de gestión de usuarios (detrás de rol "Administrador", `RequireAuth role=` + `RoleGuard` del backend) — `UsersManagement.tsx`, probada en navegador real (Playwright)
  - [x] Borrado permanente (`UsersService.hardDelete`, `DELETE /users/:id/permanent`) — separado del soft-delete normal (`remove()`), que sigue siendo el "eliminar" de uso diario. Hard-delete real, con guard de auto-eliminación (409) y violación de FK traducida a 409 legible (mismo patrón que `RolesService.remove`) cuando el usuario ya tiene historial asociado. Botón en `UsersManagement.tsx` con `window.confirm()`, oculto en la fila del propio admin logueado. Verificado en navegador real (Playwright): la fila desaparece y no vuelve tras recargar.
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

_(Documentado en `CLAUDE.md` regla 20, sin implementar todavía — decisión ya tomada: stock por sucursal con transferencias.)_

- [ ] Migración: tabla `branches` (con seed de "Sucursal Principal")
- [ ] Agregar `branch_id` a: `cash_registers`, `inventory_kardex`, `purchase_receipts`, `stock_adjustments`, `staff`
- [ ] `stock_transfers`/`stock_transfer_details` (traslados entre sucursales, par OUT/IN atómico)
- [ ] Frontend: selector de sucursal activa, pantalla de traslados

## Fase 5 — Vertical: Agenda (barbería / tatuadores)

_(Módulo opcional vía `business_modules` — regla 17-19.)_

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
- [ ] Permisos granulares por rol (hoy `discount_authorized_by` valida por _nombre_ de rol hardcodeado — limitación conocida, regla 13)
- [ ] Reportes/analítica (excluido a propósito en la ronda de selección de módulos)
