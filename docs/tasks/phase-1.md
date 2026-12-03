# Fase 1: acceso, negocios, locales y miembros

**Resultado:** el operador crea un negocio e invita a su dueño; el dueño administra a sus empleados; nadie ve datos de otro negocio y cada cambio queda auditado.

**Depende de:** la fase 0 terminada. Cómo tomar una tarea: [CONTRIBUTING.md](../../CONTRIBUTING.md).

## Decisiones (tomadas el 2026-11-30)

- [x] Seguridad por filas (RLS) además del filtro por `business_id`.
- [x] El operador crea los negocios por invitación; no hay registro público. El dueño gestiona a sus empleados.
- [x] Registro de auditoría de quién hizo y quién autorizó cada cambio.

- [x] El segundo factor de autenticación se omite por ahora: no se diseña ni se implementa en esta fase.

## A resolver en T1.0 (hallazgos de T0.3)

- Con `FORCE ROW LEVEL SECURITY` y políticas solo para `erp_app`, `erp_owner` ve **0 filas** (comprobado). Afecta a las migraciones que rellenen datos y, previsiblemente, a la función `SECURITY DEFINER` de invitaciones si su dueño es `erp_owner`: hay que darle una política propia o un rol dedicado.
- `erp_app` recibe por defecto lectura y escritura en toda tabla nueva de `public`. La migración de `audit_log` debe quitarle `UPDATE` y `DELETE`, y la tabla de control de migraciones no debe quedar a su alcance.
- Las funciones que use `erp_platform` necesitan `GRANT EXECUTE` explícito.

## Pendiente de la auditoría de seguridad de la fase 0

Antes de usuarios reales. Cada punto va en la tarea indicada.

- [x] (T1.2) Quitar de `01-roles.sh` el `GRANT EXECUTE` por defecto sobre funciones a `erp_app`: hoy alcanzaría también a funciones `SECURITY DEFINER` futuras. Dar permisos función por función y fijar `search_path` en las `SECURITY DEFINER`. En un entorno ya creado, requiere una migración o recrear el volumen.
- [x] (T1.2) Ampliar `verify-database.sql`: `erp_app` sin `TRUNCATE`, `REFERENCES` ni `TRIGGER`; sin acceso a `erp_migrations`; `audit_log` sin `UPDATE` ni `DELETE`; políticas `TO erp_app` con `nullif`; lista permitida de funciones `SECURITY DEFINER`.
- [x] (T1.5) `trust proxy` con un salto, comprobación de `Origin` y límites de solicitudes, incluido `/api/health` (público: consulta dos dependencias y registra un aviso por llamada cuando fallan).
- [x] (T1.12) **No publicar en un dominio público la web actual:** el ingreso de la plantilla acepta cualquier contraseña. Definir también una política CSP. Resuelto en T1.12 (ingreso real y CSP con nonce).
- [x] (T1.14) Red `backend` interna más una red de salida solo para los workers; superusuario de PostgreSQL solo por socket local. Resuelto con la red `egress` y con `infra/postgres/pg_hba.conf` (se carga con `hba_file`, así que vale también para volúmenes ya creados; por TCP solo entran los tres roles de la aplicación, con clave). El humo comprueba ambas cosas. La api, la web, Garage y Caddy conservan salida a internet por `edge`.
- [ ] (Antes del primer despliegue) Respaldos cifrados y autenticados fuera del VPS. `pg_restore` corre como superusuario: restaurar **solo** copias de confianza. Los archivos de Garage no se respaldan.
- [ ] (Antes del primer despliegue) Auditoría de dependencias en CI (hecha en `chore/dependency-audit-ci`, 2026-12-03) y despliegue de imágenes por digest (pendiente).

## Hallazgos abiertos de las revisiones (2026-11-30)

Las revisiones de código y seguridad de T1.2 a T1.11 no encontraron hallazgos graves. Lo corregido está en el historial. Quedan:

**Por decidir (cambian una regla aprobada):**

- [x] Con un cajero activo se puede invitar (también dueños), cambiar miembros y editar el negocio, sus locales y módulos. Así, quien conozca el PIN de un dueño puede crearse una cuenta de dueño con clave propia, aunque el PIN «no reemplaza la clave». Aprobado el 2026-12-03 y resuelto en `fix/account-required-management`: esas rutas, y restablecer un PIN ajeno, exigen la cuenta (`account: true`); la web las deja solo para consultar. Las invitaciones que se hayan creado antes así siguen valiendo: revisarlas en «Equipo» y en la auditoría.
- [x] El contador por IP sube antes de comprobar `Origin`: otro sitio abierto en un local puede agotar el límite de ingreso de esa IP. Propuesta: comprobar `Origin` y el tipo de contenido antes. Aprobado el 2026-12-03 y resuelto en `fix/origin-before-rate-limit` (sección 6.6 del diseño).
- [ ] El límite de ingreso por correo es global y cuenta también los ingresos correctos: quien conozca un correo puede impedir que su dueño entre. Propuesta: contar los fallos por correo e IP, con un tope global más alto.
- [x] Cookie de acceso con prefijo `__Host-` (cambia el nombre `erp_at`). Aprobado el 2026-12-03 y resuelto en `fix/host-prefix-cookie`: la cookie es `__Host-erp_at`; las sesiones abiertas se renuevan solas (sección 6.1 del diseño). Safari sigue sin verificar.
- [ ] Operador que invita como dueño a quien ya es miembro con otro rol: la invitación no se puede aceptar.

**Para más adelante:**

- [ ] La cookie de renovación `erp_rt` no admite `__Host-` (su `Path` es `/api/auth`): quien controle un subdominio podría fijar una propia con un `Path` más largo y, al vencer el acceso, dejar a la persona dentro de la sesión de quien la fijó (deducido de las reglas de cookies, sin probar). Opciones: rechazar solicitudes con `erp_rt` repetida, o pasarla a `Path=/` con el prefijo (viajaría en todas las solicitudes).
- [ ] `write` no vuelve a leer la sesión: una revocación o cambio de cajero entre la autorización y la escritura no se nota (ventana de milisegundos).
- [ ] Si encolar falla al recuperar la clave, el enlace anterior ya quedó invalidado.
- [ ] Un miembro puede bloquear a propósito los PIN del local; falta un límite por persona o un aviso al dueño.
- [ ] Los nombres del negocio y de quien invita aparecen en correos del dominio de la plataforma (riesgo de suplantación de texto).
- [ ] Los trabajos de correo fallidos conservan en Valkey, sin plazo, el destinatario y el enlace.
- [ ] En desarrollo, la api escucha en todas las interfaces y acepta el `X-Forwarded-For` del cliente.
- [ ] El token de invitación o recuperación queda en la barra y en el historial hasta usarse: quitarlo de la URL al leerlo (`use-link-token.ts`).
- [ ] En el stack local, el Mailpit de `127.0.0.1:8025` no pide clave ni valida `Host`, y Caddy publica 80 y 443 en toda la red local.
- [ ] `pg_hba.conf` deja a los tres roles de la aplicación conectarse a cualquier base: fijar el nombre.
- [ ] Cuatro vulnerabilidades moderadas en dependencias de desarrollo (dos de `glob` y dos de `minimatch`, todas vía Jest; al 2026-12-03). Corregirlas exige forzar versiones mayores; `pnpm audit --prod` no reporta ninguna.
- [ ] Otro sitio abierto en un local todavía puede gastar los límites por IP de las rutas `GET` (por ejemplo, con imágenes que apunten a `/api/auth/me` o `/api/health`): en ellas no se comprueba `Origin`. Opción: no contar ni atender las que el navegador marque con `Sec-Fetch-Site: cross-site` (deducido del código, sin probar en un navegador).

La auditoría final de seguridad (T1.14) no encontró hallazgos críticos ni altos. El primero de la lista «Por decidir», de severidad media, se resolvió el 2026-12-03.

## Tareas

| Tarea | Depende de | Persona |
| ----- | ---------- | ------- |
| T1.0 Diseño de la fase | Fase 0 |  |
| T1.1 Reglas compartidas | T0.2 |  |
| T1.2 Base del aislamiento (RLS) | T1.0 |  |
| T1.3 Tablas de acceso y negocios | T1.2 |  |
| T1.4 Auditoría | T1.3 |  |
| T1.5 Sesiones | T1.3 |  |
| T1.6 Operador y alta de negocios | T1.4, T1.5 |  |
| T1.7 Invitaciones, recuperación y correos | T1.6 |  |
| T1.8 Contexto del negocio y locales | T1.4, T1.5 |  |
| T1.9 Miembros y roles | T1.7, T1.8 |  |
| T1.10 PIN | T1.9 |  |
| T1.11 Activación de módulos | T1.8 |  |
| T1.12 Conectar las pantallas | T1.5 a T1.11 |  |
| T1.13 Aislamiento y punta a punta | T1.12 |  |
| T1.14 Cierre de la fase | T1.13 |  |

## Orden y trabajo en paralelo

| Ola | En paralelo |
| --- | ----------- |
| 1 | T1.0 y T1.1 |
| 2 | T1.2, luego T1.3 |
| 3 | T1.4 y T1.5 |
| 4 | T1.6 y T1.8 |
| 5 | T1.7 y T1.11 |
| 6 | T1.9, luego T1.10 |
| 7 | T1.12, T1.13 y T1.14, en ese orden |

T1.12 puede avanzar por partes a medida que cada api esté integrada.

## Detalle

Toda ruta de un negocio incluye su prueba de aislamiento: alguien de otro negocio recibe 404. Todo cambio de la lista de «Audit log» en `CLAUDE.md` escribe su registro en la misma transacción.

Como referencia para sesiones, CSRF y sus pruebas está el código anterior (commit `51fcedb`). Se porta el comportamiento, no el código.

- [x] **T1.0 Diseño** ([aprobado](../design/phase-1.md) el 2026-11-30). Contratos de la api de la fase (rutas, DTO, códigos de error) en `@app/types`, y el orden de las migraciones.
  - Listo cuando: una persona los aprueba antes de empezar T1.2.
- [x] **T1.1 Reglas compartidas.** `normalizeRut`, `formatRut`, `normalizePhone`, `formatPhone`, `cleanLine`, `cleanText`, `nameKey`, `isNameTaken`. `can()` ya existe: se amplía si hace falta. Reglas aprobadas: la ñ se distingue de la n, solo teléfonos chilenos y la limpieza puede separar emojis compuestos. Pendiente antes de usarlas con datos reales: rechazar nombres que se ven vacíos (braille en blanco, uso privado, tilde suelta) y recalcular `name_key` al cambiar la versión mayor de Node.
  - Listo cuando: están en `@app/utils` con cobertura completa.
- [x] **T1.2 Base del aislamiento.** `TenantDb.run`, permisos de los tres roles de base de datos y las pruebas generales de RLS.
  - Listo cuando: las cuatro pruebas de `CLAUDE.md` corren en CI como `erp_app` contra PostgreSQL real, y fallan si una tabla con `business_id` queda sin política.
  - Hecho: `01-roles.sh` ya no da permisos por defecto a `erp_app` (D2) y la migración `0001_restrict_default_privileges.sql` deja igual las bases ya creadas, sin recrear volúmenes (probado con un volumen del script anterior). `TenantDb` (`run`, `runAsUser`, `runGlobal`) y `PlatformDb` en `infra/database/tenant-db.ts`; la api exige `DATABASE_URL_PLATFORM` y abre un pool de 3 conexiones como `erp_platform`. El migrador deshace toda migración que deje una tabla con `business_id` (o `businesses`) sin RLS activada, forzada y con política. `verify-database.sql` suma las comprobaciones de la sección 2.6 del diseño (con las diferencias anotadas allí). Pruebas: `tenancy.int-spec.ts` (las cuatro de `CLAUDE.md`, como `erp_app`, con una tabla de prueba), `migrator.int-spec.ts` y `test/verify-database.int-spec.ts`, que rompe cada regla y espera su línea.
  - Para las tareas siguientes: cada migración concede sus permisos (por columna cuando importa) y ninguna función recibe `EXECUTE` sin pasar por la lista de `verify-database.sql`. Los repositorios reciben el `Tx` de `TenantDb`; nada se encola dentro de la transacción. El humo no se pudo correr en T1.2 (el stack local estaba en uso); un stack local creado antes de T1.2 marca los permisos por defecto en el humo hasta que corre `migrate`.
- [x] **T1.3 Tablas.** Las de la fase 1 de `docs/PRODUCT.md` (salvo `audit_log`), con sus políticas, incluida la lectura previa al contexto y la función de invitaciones.
  - Listo cuando: aplica sobre una base vacía y las restricciones y políticas se prueban.
  - Hecho: migraciones 0002 a 0010. Con D1-B no hay función de invitaciones. `access-tables.int-spec.ts` prueba como `erp_app` y `erp_platform` los permisos por columna, las políticas, las restricciones y el aislamiento entre dos negocios con datos que se solapan; aplica sobre una base vacía y la segunda ejecución no hace nada. `verify-database.int-spec.ts` ahora corre contra las tablas reales (solo `audit_log` sigue simulada hasta T1.4). No se corrió el humo. Pendientes para T1.6 en la sección 4 del diseño.
- [x] **T1.4 Auditoría.** Tabla de solo inserción, `AuditService.record` y la lista de campos permitidos por entidad.
  - Listo cuando: `UPDATE` y `DELETE` fallan, un rollback no deja registro y ninguna entrada guarda claves, PIN, tokens ni datos personales de clientes.
  - Hecho: migración 0011 y `modules/audit/` (`AuditService.record` y su repositorio). Un campo permitido que traiga un objeto anidado hace fallar la transacción. La lectura (`GET /audit`) necesita la política de rutas de negocio y va con T1.8.
- [x] **T1.5 Sesiones.** Ingreso, renovación con rotación y detección de reuso, cierre, cookies, CSRF por `Origin` y límite de intentos.
  - Listo cuando: las pruebas de punta a punta cubren ingreso, rotación, reuso y cierre.
  - Hecho: `modules/auth/` (`/auth/login`, `refresh`, `logout`, `me` y `password`; argon2id y reglas de clave) y en `http/` las políticas de ruta, `Origin` y tipo JSON, `X-Request-Id`, `trust proxy` 1 y los límites en Valkey, también en `/api/health`. `auth.int-spec.ts` lo prueba por HTTP contra PostgreSQL y Valkey reales, con las carreras en orden fijo. Variables nuevas: `APP_URL` y `JWT_ACCESS_SECRET`. Una ruta con política `business` todavía no se registra. Diferencias y pendientes: [diseño, sección 6.6](../design/phase-1.md#66-implementado-en-t15). No se corrió el humo.
  - Para las tareas siguientes: T1.7 agrega la limpieza diaria de sesiones y tokens vencidos (no se hizo) y sus límites en `LIMITS`. T1.8 implementa `business` en `http/routes.ts` y agrega su caso a `SUPPORTED`. T1.10 reemplaza el 403 provisorio de `/auth/me` con cajero activo, y pone los límites de PIN fuera de `/auth/` en modo de fallo cerrado. T1.12: el cambio de clave va bajo el mismo candado `erp-refresh` que la renovación, porque también rota el token.
- [x] **T1.6 Operador.** `pnpm platform:create`, `pnpm business:create`, rutas `/api/platform/...`, suspender y reactivar.
  - Listo cuando: solo el operador accede, el negocio nace con una invitación de dueño y el rol de plataforma no puede leer datos del negocio.
  - Hecho: `modules/platform/` y los comandos en `src/cli/` (también dentro de la imagen de la api). `platform.int-spec.ts` y `test/cli.int-spec.ts` los prueban con el rol `erp_platform` real. Sin migraciones. Diferencias: [diseño, sección 7.7](../design/phase-1.md#77-implementado-en-t16-y-t17). No se corrió el humo.
- [x] **T1.7 Invitaciones y correos.** Aceptar, reenviar, revocar y recuperar la clave, por la cola `email`.
  - Listo cuando: los enlaces son de un solo uso, vencen en 24 h y repetir el trabajo de correo es seguro.
  - Hecho: invitaciones en `modules/members/`, recuperación y activación en `modules/auth/`, cola `email` y limpieza diaria (`schedule`) en la api, y envío por SMTP en `apps/workers/src/email/` (probado con Mailpit, procesando el mismo trabajo dos veces). Diferencias: [diseño, sección 7.7](../design/phase-1.md#77-implementado-en-t16-y-t17). No se corrió el humo.
  - Para las tareas siguientes: T1.9 invita y gestiona miembros sobre estas rutas e `InvitationIssuer`. T1.10 agrega los límites de PIN a `LIMITS`. T1.12 conecta `/invitacion`, `/recuperar` y `/plataforma`. T1.13 todavía debe decidir cómo leer Mailpit en el stack local.
- [x] **T1.8 Negocio y locales.** Contexto por ruta, políticas de ruta, locales y negocio suspendido en solo lectura.
  - Listo cuando: pasan las pruebas de aislamiento, incluido un local de otro negocio.
  - Hecho: la política `business` ya se registra (`http/routes.ts` y `modules/businesses/business-access.service.ts`), con `GET`/`PATCH` del negocio, `GET`/`POST`/`PATCH` de locales y la lectura de la auditoría con filtros y cursor. Cada escritura bloquea la fila del negocio, repite los controles de acceso y audita en la misma transacción. Sin migraciones. Diferencias y pendientes: [diseño, sección 8.1](../design/phase-1.md#81-implementado-en-t18-y-t111). No se corrió el humo.
  - Para las tareas siguientes: una ruta de negocio declara `business`, toma el acceso con `businessOf(context)` y escribe dentro de `BusinessAccessService.write`; sus repositorios filtran por `business_id`. Las pruebas usan `test/support/business-api.ts`.
- [x] **T1.9 Miembros y roles.** El dueño invita, cambia y desactiva empleados, con roles y locales. El administrador no toca a los dueños.
  - Listo cuando: dos cambios simultáneos no pueden dejar el negocio sin dueño y nadie puede asignarse más permisos.
  - Hecho: `GET` y `PATCH` de miembros en `modules/members/`, con el negocio bloqueado. `members.int-spec.ts` prueba el aislamiento por ruta, las reglas del administrador, `MEMBER_SELF_CHANGE` y las carreras entre dos dueños. Sin migraciones. Diferencias: [diseño, sección 8.2](../design/phase-1.md#82-implementado-en-t19-y-t110). No se corrió el humo.
- [x] **T1.10 PIN.** Por miembro y local: cambiar de cajero y, desde la fase 4, autorizar descuentos y devoluciones.
  - Listo cuando: se bloquea tras 5 intentos y no reemplaza la clave de la cuenta.
  - Hecho: fijar el PIN propio, restablecer, listar cajeros y cambiar de cajero; `/auth/me` describe al cajero. `cashiers.int-spec.ts` prueba el aislamiento por ruta y el bloqueo con 8 intentos simultáneos. La pantalla llega con `/caja` en la fase 4; autorizar descuentos con PIN, también. Diferencias: [diseño, sección 8.2](../design/phase-1.md#82-implementado-en-t19-y-t110). No se corrió el humo.
  - Para las tareas siguientes: T1.12 conecta `/equipo` y `/cuenta`. Con `acting`, la web decide con `acting.roles` y `acting.valid`.
- [x] **T1.11 Módulos.** `MODULE_DISABLED` en las rutas de un módulo apagado.
  - Listo cuando: se prueba con un módulo activado y uno apagado.
  - Hecho: `PUT /businesses/:businessId/modules/:module` (solo el dueño; repetirlo no registra nada) y `MODULE_DISABLED` con `details.module` para las rutas que declaren `module`. Todavía no hay rutas de un módulo: se prueba con rutas que solo existen en `business-policy.int-spec.ts`.
- [x] **T1.12 Pantallas.** Conectar la plantilla: `lib/api.ts`, `AuthProvider`, ingreso, invitación, plataforma, equipo, ajustes y auditoría. Se eliminan la sesión y los datos simulados de estas pantallas.
  - Listo cuando: ninguna de esas pantallas usa `lib/demo`.
  - Hecho: sección 12 del diseño en `apps/web` (más `/recuperar` y `/cuenta`); solo inicio, caja, inventario, agenda y clientes usan `lib/demo`, tras el ingreso y marcadas como ejemplo. CSP con un nonce por solicitud en `app/start.ts`, solo en producción: `script-src 'self' 'nonce-…'`, sin `unsafe-inline` ni `unsafe-eval`. Vitest cubre la lógica de `lib/`. Un recorrido temporal con Playwright (Chromium, fuera del repositorio) pasó contra la api y los workers reales y el build de producción, detrás de un proxy local, sin violaciones de CSP. No se corrió el humo, ni con Caddy, ni la imagen Docker de la web, ni en Firefox o Safari.
  - Para T1.13: el recorrido de Playwright del repositorio sigue pendiente.
- [x] **T1.13 Aislamiento y punta a punta.** Flujo completo en Playwright: operador crea el negocio, el dueño acepta, invita a un cajero y el cajero entra.
  - Listo cuando: el flujo pasa y cada ruta de negocio tiene su prueba de aislamiento.
  - Hecho: `pnpm test:web` (`apps/web/e2e/`) pasa contra el stack de producción local, dos veces sobre la misma base. `test/isolation-coverage.spec.ts` (sin Docker) falla si una ruta `business` no tiene caso en `test/support/business-route-cases.ts` o usa un parámetro no declarado, y `test/isolation.int-spec.ts` ejecuta las 17. Los ids que viajan en el cuerpo no se descubren solos: se declaran en el caso (`foreignInBody`). Mailpit: [diseño, sección 11](../design/phase-1.md#11-correos-por-la-cola-t17). CI suma el trabajo `e2e`, requisito para publicar; todavía no se ha ejecutado en GitHub.
- [x] **T1.14 Cierre.** Ampliar el humo (ruta protegida sin sesión: 401; otro origen: 403) y auditoría de seguridad de la fase.
  - Listo cuando: no quedan hallazgos graves abiertos.
  - Auditoría de seguridad final hecha: sin hallazgos críticos ni altos abiertos. Lo pendiente está en «Hallazgos abiertos».
  - Hecha la infraestructura (2026-11-30). El humo suma las rutas protegidas sin sesión (401), el `POST` de otro origen (403, con control positivo), un `X-Forwarded-For` del cliente a través de Caddy (comprobado en los contadores de Valkey: Caddy lo reemplaza, lo que cierra el «Sin verificar» de la sección 6.6 del diseño), la CSP con nonce, las redes y el rechazo del superusuario por TCP. `pnpm smoke` dio 49 de 49 en el volumen local existente y en uno nuevo (proyecto desechable, donde también se probaron `infra:up`, respaldo, restauración y `--overwrite-live`).
  - Al actualizar un stack en marcha a estas redes hay que hacer `down` (sin `-v`) antes de `up`: con Compose 2.39.4, `up` solo dejó contenedores sin su nombre DNS.
  - Sin probar: el VPS, Linux, arm64, un servidor SMTP real por la red `egress` y CI en GitHub.
