# Fase 0: fundamentos

**Estado: terminada el 2026-11-30** (pull request #4 integrado en `develop`). El CI terminó con éxito en GitHub, en el pull request y en `develop`.

Queda sin probar, y no bloquea la fase 1: la publicación de imágenes (solo corre en `main` y requiere la variable `VITE_APP_URL` del repositorio), un servidor Linux real, el stack completo en `arm64` y un dominio con certificado público.

**Resultado:** monorepo que levanta en Docker, con comprobaciones de salud, CI y prueba de humo. Todavía sin lógica de negocio.

Cada tarea es un pull request pequeño. Las versiones fijadas en `CLAUDE.md` y las notas de «Toolchain» se **verifican al instalar**. Cómo tomar una tarea: [CONTRIBUTING.md](../../CONTRIBUTING.md).

## Tareas

| Tarea | Estado | Depende de | Persona |
| ----- | ------ | ---------- | ------- |
| T0.1 Monorepo base | Hecha | — | — |
| T0.2 Paquetes compartidos | Hecha | T0.1 |  |
| T0.3 Infraestructura local | Hecha | T0.1 | — |
| T0.4 API mínima | Hecha | T0.2, T0.3 | — |
| T0.5 Workers mínimos | Hecha | T0.2, T0.3 |  |
| T0.6 Web mínima y plantilla | Hecha | T0.1 | — |
| T0.7 Stack de producción local | Hecha | T0.4, T0.5 | — |
| T0.8 CI | Hecha | T0.7 |  |
| T0.9 Humo y respaldo | Hecha | T0.7 |  |

## Orden y trabajo en paralelo

| Ola | En paralelo |
| --- | ----------- |
| 1 | T0.2 y T0.3 |
| 2 | T0.4 y T0.5 |
| 3 | T0.7 |
| 4 | T0.8 y T0.9 |

## Detalle

- [x] **T0.1 Monorepo base.** pnpm workspaces, `.nvmrc` (24), TypeScript estricto, lint, formato y `.env.example`.
- [x] **T0.2 Paquetes compartidos.** Hecho: `@app/types`, `@app/utils` con permisos, `formatClp` y `roundCashTotal`, con 100 % de cobertura. Ambos se compilan con `tsc` a `dist/` (ESM con tipos) y `exports` apunta ahí: la web los importa compilados y la api y los workers (CommonJS) pueden cargarlos con `require()` en Node 24. `build`, `typecheck`, `test` y `dev` compilan los paquetes en orden (`dev` además los recompila al cambiar). `pnpm test` incluye `check:cjs`, que compila un consumidor CommonJS y lo ejecuta con Node. Los imports relativos dentro de los paquetes llevan extensión `.js`. Para las tareas siguientes: el Jest en CommonJS de la api y los workers necesita `--experimental-vm-modules` para cargarlos (T0.4, T0.5), y los Dockerfiles deben copiar `tsconfig.base.json` y `tsconfig.package.json` y compilar los paquetes antes que las apps (`pnpm --filter "@app/<app>..." run build`) (T0.7).
  - Listo cuando: además la api y los workers (CommonJS) pueden importarlos compilados.
- [x] **T0.3 Infraestructura local.** `compose.yaml` y `compose.dev.yaml` con PostgreSQL, Valkey, Garage y Mailpit; scripts `env-init` y `garage-init`; creación de los roles `erp_owner`, `erp_app` y `erp_platform`.
  - Listo cuando: `pnpm infra:up` e `infra:init` dejan todo sano, repetir `infra:init` no falla y `erp_app` no tiene `BYPASSRLS`.
  - El proyecto de Compose es `erp-tiendas`. Los roles se crean en `infra/postgres/init/`, solo con el volumen de datos vacío. Verificado en Windows. Las pruebas de integración usan el mismo script de roles y la prueba de humo verifica sus permisos; el stack no se ha probado en un servidor Linux o `arm64`.
- [x] **T0.4 API mínima.** Effect + Express, validación del entorno, logs con pino, paso `pnpm db:migrate` separado (como `erp_owner`), `GET /api/health`, apagado con `SIGTERM`.
  - Listo cuando: salud responde 200 con PostgreSQL y Valkey arriba, falla si cae alguno (Testcontainers) y la api no recibe la credencial de `erp_owner`.
  - Hecho: `apps/api` (CommonJS que carga Effect 4, ESM). `createApi()` adquiere PostgreSQL, Valkey y el servidor HTTP en una capa y los libera en orden inverso, con plazo para cada uno. Salud responde 503 `SERVICE_UNAVAILABLE` sin detalles. La api exige que `DATABASE_URL` use `erp_app` y en local solo carga sus variables desde `.env`. Las migraciones se registran en el esquema `erp_migrations`, sin acceso para `erp_app` ni `erp_platform`, y el paso se niega a correr con otro rol. Todavía no hay ninguna migración. `pnpm test:int` prueba salud con cada dependencia detenida o congelada, migraciones (repetidas y simultáneas), permisos y apagado.
  - Para las tareas siguientes: la api solo pide las variables que usa; cada tarea agrega las suyas en `env.validation.ts` (T1.2: `DATABASE_URL_PLATFORM` y su pool; sesiones: `APP_URL` y `JWT_ACCESS_SECRET`). `http/routes.ts` rechaza toda ruta que no sea pública hasta que exista el control de acceso. No hay límite de solicitudes, `trust proxy` ni log de accesos. Los errores se registran como `logger.error({ err }, 'texto')`: el serializador solo deja tipo, mensaje, código y traza. T0.7: el servicio `migrate` ejecuta `node dist/infra/database/migrate.js` y es el único que recibe `DATABASE_URL_MIGRATIONS`; la api arranca con `node dist/main.js` y termina con `SIGTERM` en menos de 10 s. CI corre `pnpm test:int` (T0.8).
- [x] **T0.5 Workers mínimos.** BullMQ, salud en el puerto 3001 y un trabajo de ida y vuelta.
  - Listo cuando: una prueba encola el trabajo y se procesa; el apagado no se queda colgado con Valkey caído.
  - Hecho en `apps/workers`: el trabajo es un ping sin efectos en la cola `system-ping` (contrato en `@app/types`). `GET /health` responde 503 si Valkey no contesta, usa su propia conexión y tiene límite de tiempo. Solo se exigen `NODE_ENV`, `VALKEY_URL` y `HEALTH_PORT` (3001 por defecto). `pnpm dev` los arranca leyendo el `.env` de la raíz; sin infraestructura quedan no sanos y se conectan cuando Valkey aparece.
  - Apagado: con Valkey disponible espera hasta 25 s a los trabajos en curso; sin él, 2 s. Después corta las conexiones, porque `worker.close()` de BullMQ no resuelve con Valkey caído. Un trabajo cortado se vuelve a entregar, así que **todo procesador debe ser idempotente**.
  - `pnpm test:int` (Testcontainers, requiere Docker) corre los `test:int` de cada paquete; en CI los corre el trabajo `integration` (T0.8). Las pruebas de `SIGTERM` sobre el proceso se saltan en Windows.
  - Pendiente para T0.7: en `compose.yaml`, `stop_grace_period` de al menos 30 s (Docker mata el proceso a los 10 s por defecto), arrancar con `node dist/main.js` (sin `pnpm` de por medio, para que reciba la señal) y usar `GET /health` como healthcheck.
- [x] **T0.6 Web mínima y plantilla.** TanStack Start, Tailwind v4, shadcn/ui, `/healthz` y la [plantilla de interfaz](../../apps/web/AGENTS.md).
- [x] **T0.7 Stack de producción local.** Dockerfiles, `compose.prod.yaml`, `compose.local.yaml`, Caddy y el servicio `migrate` del que depende la api.
  - Listo cuando: `pnpm stack:up` deja todos los servicios sanos y solo Caddy publica puertos.
  - Hecho: `infra/docker/backend.Dockerfile` (api, `migrate` y workers) y `web.Dockerfile` sobre `node:24.22.3-alpine`; `.dockerignore` por lista de permitidos; `infra/caddy/Caddyfile` (app, `s3.` y `media.`); `compose.prod.yaml`, `compose.local.yaml` y los scripts `stack:up`, `stack:init` y `stack:down`. Cada contenedor recibe solo sus variables (sin `env_file`) y solo `migrate` recibe la credencial de `erp_owner`. La web queda en una red sin acceso a PostgreSQL ni a Valkey. Las apps corren como `node`, sin capacidades de Linux; las imágenes de terceros conservan su usuario por defecto. `compose.dev.yaml` deja las apps y Caddy en un perfil que nadie activa, así que `pnpm infra:up` sigue levantando solo la infraestructura.
  - Verificado a mano en Windows (Docker Desktop) con un proyecto desechable: stack sano desde cero, solo Caddy publica 80 y 443, redirección a HTTPS, salud, `media.` y `s3.`, migración antes de la api (y api sin arrancar si la migración falla), apagado con código 0 (también los workers sin Valkey) y `pnpm infra:up` sin apps. Las imágenes `arm64` se construyeron y se probaron con emulación: la api y los workers cargan sus módulos y `/healthz` de la web responde; el stack completo no se ha probado en `arm64`, en un servidor Linux ni con un dominio real y Let's Encrypt.
  - Para las tareas siguientes: una variable nueva de una app se agrega también en `compose.yaml` (no llega sola desde `.env`). `migrate` no construye su imagen: antes de `up` hay que correr `build` (`stack:up` lo hace) o `pull`. Mailpit del stack local no publica puertos: si la prueba de humo necesita leer correos (T0.9 o fase 1), habrá que decidir cómo exponerlo. T0.8: las imágenes se llaman `${IMAGE_PREFIX}/{api,workers,web}:${IMAGE_TAG}` y la web se construye con `--build-arg VITE_APP_URL`, así que la imagen publicada sirve para un solo dominio. T0.9: en el equipo local el certificado es de la autoridad propia de Caddy (`curl -4 -k`).
- [x] **T0.8 CI.** **El flujo nuevo todavía no ha corrido en GitHub.**
  - Listo cuando: el flujo completo pasa en GitHub.
  - Hecho en `.github/workflows/ci.yml`: `quality` (lint, formato, tipos, pruebas y compilación) e `integration` (`pnpm test:int`); en pull requests y en `develop`, `images` construye api, workers y web para `amd64` y `arm64` sin iniciar sesión ni publicar; en cada push a `main`, `publish` sube `ghcr.io/<dueño>/<repositorio>/{api,workers,web}:<SHA del commit>` (en minúsculas), solo si pasan `quality`, `integration` y `publish-config`. Solo `publish` tiene `packages: write` y el único secreto es `GITHUB_TOKEN`. Las acciones van fijadas por SHA y las imágenes de QEMU y BuildKit por versión y digest. Las pruebas `images.spec.ts` de la api y los workers fallan si una imagen de Testcontainers no coincide con `compose.yaml`; una imagen escrita directo en `new GenericContainer(...)`, sin pasar por `images.ts`, no se detecta.
  - Verificado en local: `actionlint` sin errores; los pasos de `quality` y `pnpm test:int` (con `SIGTERM` real) en un contenedor Linux limpio con Node 24, a partir de `git archive`; las tres imágenes construidas para ambas arquitecturas con la misma versión de BuildKit y probadas (la api y los workers cargan sus módulos y `/healthz` de la web responde; `arm64` con emulación); y el script de `publish-config` con valores válidos e inválidos.
  - Sin verificar hasta que corra en GitHub: el flujo en un runner, la instalación de QEMU con la imagen fijada, la caché `gha`, el inicio de sesión y la publicación en GHCR, y los tiempos.
  - Pendiente del dueño: crear la variable `VITE_APP_URL` antes de integrar en `main` (ver [CONTRIBUTING.md](../../CONTRIBUTING.md#integración-continua)).
- [x] **T0.9 Prueba de humo y respaldo.** `pnpm smoke` e `infra/scripts/backup.sh`.
  - Listo cuando: el humo pasa contra `https://localhost` y se restaura un respaldo en una base aislada.
  - Hecho: `pnpm smoke`, `pnpm backup` y `pnpm restore` (`infra/scripts/`; uso en [CONTRIBUTING.md](../../CONTRIBUTING.md)). El humo es de solo lectura fuera de `localhost` salvo `--allow-writes`. Humo y restauración comparten las comprobaciones de la base (`infra/scripts/sql/verify-database.sql`): roles, dueños, permisos y RLS de toda tabla con `business_id`. Restaurar es seguro por defecto (PostgreSQL aislado); reemplazar la base en uso exige `--overwrite-live=<proyecto>/<base>` y conserva la anterior.
  - Verificado a mano en Windows (Docker Desktop) con un proyecto desechable. El humo pasa (31 comprobaciones) y falla al detener los workers, Garage, Caddy o Valkey, al pausar los workers o su cola, al dar `BYPASSRLS`, `SUPERUSER` o `erp_owner` a un rol de las apps, al crear una tabla de negocio sin RLS, al publicar el puerto de PostgreSQL y al abrir el bucket privado. Como todavía no hay migraciones, el respaldo se probó con tablas de prueba (RLS forzada, política, tabla de solo inserción, permisos de `erp_platform` y una función `SECURITY DEFINER`): datos, dueños, permisos, políticas y secuencias llegaron iguales, tanto a la base aislada como al reemplazar la base en uso, y las dos vueltas atrás probadas dejaron la base como estaba. `pg_restore` rechazó el archivo truncado en cada punto probado y un `pg_dump` interrumpido no dejó archivo. En un contenedor Debian se probaron la sintaxis con `dash`, los permisos `700`/`600` y la retención, con un `docker` simulado.
  - Pendiente: los objetos de Garage **no se respaldan**; no hay copia cifrada fuera del VPS ni cron instalado; los scripts no se han ejecutado contra Docker en Linux, en `arm64`, en el VPS ni contra un dominio real (del modo remoto solo se probaron las rutas de fallo y de omisión). El humo todavía no corre en CI. En el VPS hay que ejecutarlo con `SMOKE_DOCKER=required` (para el futuro script de despliegue).
  - Para las tareas siguientes: cada fase amplía el humo con sus flujos. Una tabla con `business_id` sin RLS forzada y política hace fallar el humo y la verificación de respaldos. La prueba de humo todavía no lee correos: Mailpit del stack local sigue sin publicar puertos.

**Fase terminada** cuando todas las tareas están integradas y pasan las pruebas y el humo.
