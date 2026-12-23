# Cómo colaborar

## Antes de empezar

Lee en este orden:

1. [CLAUDE.md](CLAUDE.md): stack y reglas de negocio.
2. [docs/PRODUCT.md](docs/PRODUCT.md): alcance y modelo de datos.
3. [ROADMAP.md](ROADMAP.md), [docs/tasks](docs/tasks/README.md) y el archivo de la fase: qué hay que hacer.
4. [apps/web/AGENTS.md](apps/web/AGENTS.md): si vas a tocar pantallas.

## Tomar una tarea

1. Anota tu nombre en la columna «Persona» del archivo de la fase.
2. Revisa de qué tareas depende: deben estar integradas.
3. Trabaja solo en esa tarea y, en el mismo pull request, actualiza su estado.

Cada quien usa las herramientas de IA como prefiera. Quien abre el pull request responde por el resultado.

## Preparar el equipo

Requisitos: Bun 1.4.5 y Docker con Compose. En Windows, ejecuta `env:init` e `infra:init` desde **Git Bash**: necesitan `sh`, que PowerShell y CMD no tienen.

```bash
bun install
bun run env:init   # crea .env con secretos aleatorios; no sobrescribe uno existente
bun run infra:up   # PostgreSQL, Valkey, Garage y Mailpit; espera a que estén sanos
bun run infra:init # Garage: layout, clave y buckets (se puede repetir)
bun run db:migrate # aplica las migraciones como erp_owner (se puede repetir)
bun run dev:seed   # negocio de prueba y una cuenta por rol (se puede repetir)
# `bun run dev:setup` hace infra:up, infra:init, db:migrate y dev:seed de una vez
bun run dev        # web (:3100), api (:3000) y workers (salud en :3001/health)
bun run infra:down # detiene los contenedores y conserva los datos
```

Tras `dev:seed`, la web en desarrollo entra sola como dueño y un selector abajo a la derecha cambia de rol. Con `NODE_ENV=development` la api no limita los ingresos, para que cambiar de rol nunca termine en el login. Nada de esto va en el build de producción. Para ver el login, cierra sesión.

El negocio de prueba trae dos locales, catálogo, proveedores, clientes con fiado, citas y unos seis meses de ventas y compras. Los datos salen de [dev-data.ts](apps/api/scripts/dev-data.ts), son iguales para todo el equipo y terminan en el momento en que corres `dev:seed`; vuelve a correrlo para traer la actividad hasta hoy. Solo reemplaza las filas que creó el propio seed y devuelve sus productos a los valores originales.

> **Si tu `.env` es anterior a T1.7** (correos), le faltan `SMTP_HOST`, `SMTP_PORT` y `MAIL_FROM`: sin ellas los workers no arrancan y Compose se detiene con `set SMTP_HOST in .env` (o la variable que falte), también en `infra:up`. `env:init` no sobrescribe un `.env`: copia esas líneas de [.env.example](.env.example) (con `SMTP_SECURE`, `SMTP_USER` y `SMTP_PASS`). Los valores de ejemplo apuntan a Mailpit; en el VPS van los de tu proveedor SMTP.

Las pantallas de acceso, inicio, catálogo, plataforma, equipo, cuenta, ajustes y auditoría usan la api, así que necesitan la infraestructura. Caja, inventario, agenda y clientes todavía muestran datos de ejemplo, también tras el ingreso. Sin `.env`, la api y los workers registran qué les falta.

- `GET /api/health` responde 200 si PostgreSQL y Valkey contestan y 503 si no; el motivo queda en el log. En desarrollo la web reenvía `/api` a la api, así que también sirve http://localhost:3100/api/health. Para otra dirección, define `API_INTERNAL_URL` en la terminal (la web no la lee desde `.env`).
- La api y el paso de migraciones leen del `.env` **solo sus variables**: la api nunca recibe `DATABASE_URL_MIGRATIONS` ni las claves de otros roles. Una variable ya definida en la terminal tiene prioridad. Si cambias `.env`, reinicia `pnpm dev`.
- La api usa el puerto 3000; se cambia con `API_PORT` (y entonces también `API_INTERNAL_URL` para la web).
- Cómo escribir una migración: [apps/api/src/infra/database/migrations](apps/api/src/infra/database/migrations/README.md).

- PostgreSQL solo admite al superusuario por su socket local, dentro del contenedor ([infra/postgres/pg_hba.conf](infra/postgres/pg_hba.conf)): desde tu equipo conéctate con un rol de la aplicación (`erp_owner`, `erp_app`, `erp_platform`). Como superusuario: `docker compose -f compose.yaml exec postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"'`. Un volumen ya creado toma la regla al recrear el contenedor, sin perder datos. Si cambias ese archivo, reinicia `postgres`.
- Los puertos solo escuchan en `127.0.0.1`: PostgreSQL 5432, Valkey 6379, Garage 3900 (S3) y 3902 (bucket público), Mailpit 1025 (SMTP) y [8025](http://localhost:8025) (correos). Deben estar libres.
- El proyecto de Compose se llama `erp-tiendas`, igual que el de la versión anterior. Si la ejecutaste en tu equipo, respalda lo que necesites y elimina antes sus contenedores y volúmenes.
- Los volúmenes guardan las claves con las que se crearon. **No borres `.env` si quieres conservar los datos**: con claves nuevas, los volúmenes antiguos dejan de aceptar las conexiones.
- Los roles de la base se crean solo en el primer arranque (volumen vacío). Si cambias `infra/postgres/init/`, o ese primer arranque falla (PostgreSQL queda `unhealthy`), hay que recrear los volúmenes. Para borrar **todos los datos locales** de este proyecto: `docker compose -f compose.yaml -f compose.dev.yaml down -v`.
- Para probar desde cero sin tocar tus datos, detén tu entorno (`pnpm infra:down`) y usa otro nombre de proyecto: `export COMPOSE_PROJECT_NAME=erp-prueba` antes de `infra:up` e `infra:init`. Al terminar, `down -v` en esa misma terminal borra solo ese proyecto.

## Primer operador y primer negocio

No hay registro público: el operador de la plataforma crea los negocios. Cada comando deja un enlace por correo que vence en 24 h; lo envían los workers (en desarrollo y en el stack local llega a Mailpit, [127.0.0.1:8025](http://127.0.0.1:8025)).

Con las apps en el equipo (`infra:up`, `db:migrate` y `bun run dev`):

```bash
bun run platform:create <email-del-operador>
bun run business:create "<nombre>" <email-del-dueño> --operator <email-del-operador>
```

Con el stack en Docker, dentro del contenedor de la api. En el stack local:

```bash
docker compose -f compose.yaml -f compose.prod.yaml -f compose.local.yaml exec api \
  bun --no-env-file dist/cli/platform-create.js <email-del-operador>
docker compose -f compose.yaml -f compose.prod.yaml -f compose.local.yaml exec api \
  bun --no-env-file dist/cli/business-create.js "<nombre>" <email-del-dueño> --operator <email-del-operador>
```

En el VPS son los mismos comandos **sin** `-f compose.local.yaml` (y envían correos reales).

- `--operator` indica quién queda como autor del alta. Se puede omitir solo si hay exactamente un operador activo.
- El operador activa su cuenta con el enlace de su correo; también puede crear negocios desde `/plataforma`.

## Stack de producción local

Levanta en Docker lo mismo que irá al VPS (imágenes reales, Caddy y HTTPS) en https://localhost. Usa el mismo proyecto y los mismos volúmenes que el entorno de desarrollo, así que **no pueden correr a la vez**. Los puertos 80 y 443 deben estar libres.

```bash
pnpm infra:down  # si el entorno de desarrollo está arriba
pnpm stack:up    # construye las imágenes, migra y espera a que todo esté sano
pnpm stack:init  # Garage: layout, clave y buckets (solo hace falta con volúmenes nuevos)
pnpm stack:down  # detiene los contenedores y conserva los datos
```

- `compose.local.yaml` fija `DOMAIN=localhost` y agrega Mailpit, que atrapa todos los correos. Además de Caddy, solo él publica un puerto: su interfaz y API en [127.0.0.1:8025](http://127.0.0.1:8025), alcanzable solo desde tu equipo (el SMTP no se publica). Nunca se usa en el VPS.
- El certificado lo emite la autoridad local de Caddy, así que el navegador mostrará una advertencia (con `curl`, usa `curl -4 -k https://localhost/api/health`).
- Los contenedores no leen el `.env` completo: `compose.yaml` entrega a cada uno solo sus variables y arma las URL internas. Las claves van dentro de esas URL, así que deben ser seguras para una URL (las de `env:init` lo son).
- Usa `stack:down` para detenerlo: con `compose.dev.yaml`, las apps quedan en un perfil inactivo y `infra:down` no las detiene.
- Redes: `edge` (Caddy, web, api y Garage); `backend`, **interna** (sin salida a internet: api, workers, migrate, PostgreSQL, Valkey y Garage), y `egress`, solo de los workers, para el SMTP. La web no llega a PostgreSQL ni a Valkey. La api, la web, Garage y Caddy conservan salida a internet por `edge`.
- Docker no publica puertos de un contenedor que solo está en redes internas. Por eso `compose.dev.yaml` suma la red `host_access` a PostgreSQL, Valkey y Mailpit, y `compose.local.yaml` suma `local_ui` a Mailpit. Ninguna existe en el VPS.
- **Cuando cambian las redes** (como en T1.14), baja el stack antes de subirlo: `pnpm stack:down` (o `pnpm infra:down`) y luego `stack:up` o `infra:up`. Sin `-v`: los datos se conservan. Un `up` sobre el stack en marcha deja contenedores sin su nombre DNS (con Compose 2.39.4, la api y los workers quedaron `unhealthy` con `ENOTFOUND valkey`).

## Prueba de humo

Con el stack de producción local arriba (`stack:up` y, con volúmenes nuevos, `stack:init`):

```bash
pnpm smoke                          # contra https://localhost, con las pruebas de escritura
pnpm smoke --read-only              # no cambia nada
pnpm smoke https://erp.example.cl   # otro destino: solo lectura
SMOKE_DOCKER=required pnpm smoke https://erp.example.cl   # en el VPS
```

- Comprueba que cada servicio esté sano y `migrate` haya terminado bien; que solo Caddy publique puertos (en `localhost` se admite además Mailpit, solo en `127.0.0.1:8025`); que los roles de la base no sean superusuarios ni tengan `BYPASSRLS`, que `erp_app` y `erp_platform` no sean dueños de nada y que toda tabla con `business_id` tenga RLS forzada con política; la redirección a HTTPS, la web, `/healthz` y `/api/health`; que S3 rechace pedidos anónimos y que `media.` no entregue el bucket privado.
- Redes y base: `backend` es interna, solo los workers usan `egress`, PostgreSQL, Valkey y `migrate` están solo en `backend`, PostgreSQL y Valkey no tienen ruta de salida, la web no llega a ellos (por nombre ni por IP) y el superusuario es rechazado por TCP. Esta última deja en cada corrida dos líneas `FATAL: pg_hba.conf rejects connection` en el log de PostgreSQL: son esperadas.
- Acceso: las rutas protegidas responden 401 sin sesión; un `POST` de otro origen, 403 (y el mismo desde el origen de la app, 204); la web envía la CSP con un nonce distinto por solicitud, que sus scripts llevan. Con el stack en el equipo, además, un `X-Forwarded-For` enviado por el cliente no cambia la IP que cuenta la api (lo mira en los contadores de Valkey; sin Docker aparece como `skip`). Corren también en solo lectura: no crean sesiones ni envían correos, y no tocan las rutas de límites bajos (ingreso y enlaces), así que se puede repetir sin agotarlos.
- Las pruebas de escritura suben y descargan objetos con URL firmadas (y los borran) y encolan un ping en los workers (y lo eliminan). Nunca crean usuarios ni envían correos. En Valkey quedan las claves propias de la cola `system-ping` (contador, metadatos y eventos). Solo se activan solas si la URL **y** el stack son `localhost`; en otro destino hay que pedirlas con `--allow-writes` y ejecutar en el equipo del stack.
- Termina con código 1 si algo falla (2 si el uso es incorrecto) y no imprime secretos.
- Las comprobaciones de contenedores, redes, base, buckets e IP del cliente necesitan Docker y el stack en el mismo equipo. En `localhost` son obligatorias. En otro destino aparecen como `skip` si no se pueden hacer: en el VPS usa `SMOKE_DOCKER=required` para que eso sea un fallo. Con otro destino también falla si encuentra un contenedor de Mailpit, y el certificado TLS debe ser válido.
- Las demás variables están al comienzo de [infra/scripts/smoke.sh](infra/scripts/smoke.sh).

## Pruebas de punta a punta

Con el stack de producción local arriba, recorren la app en Chromium con Playwright:

```bash
pnpm --filter @app/web exec playwright install chromium  # la primera vez
pnpm test:web
```

- Están en `apps/web/e2e/` (`*.e2e.ts`): el alta completa (operador → negocio → dueño → local y módulos → cajero) y las rutas protegidas sin sesión. Fallan también si una pantalla rompe la CSP o lanza un error sin capturar.
- Solo corren contra `https://localhost`, porque crean cuentas y negocios.
- Crean el operador con el comando de la imagen de la api y leen los enlaces en la API de Mailpit (`http://127.0.0.1:8025/api/v1`).
- Se pueden repetir: usan correos, negocio y claves nuevos en cada ejecución y **no borran nada**, así que cada una deja un operador, un negocio y dos cuentas en la base local. Con varios operadores, `pnpm business:create` pide `--operator <email>`.
- Pasan por los límites de solicitudes de la api (por IP, entre otros 20 usos de enlaces cada 15 minutos): muchas ejecuciones seguidas responden «Hiciste demasiados intentos». Hay que esperar.
- Si fallan, la traza queda en `apps/web/test-results/` (fuera de git). Guarda claves y enlaces de esa ejecución: no la compartas.

## Respaldos y restauración

```bash
pnpm backup                    # pg_dump -Fc del stack en marcha, en ./backups
pnpm restore <archivo>         # lo verifica en un PostgreSQL aislado; no toca la base en uso
pnpm restore <archivo> --keep  # igual, y lo deja arriba para revisarlo (muestra cómo borrarlo)
pnpm restore <archivo> --overwrite-live=<proyecto>/<base>   # reemplaza la base en uso
```

- **Qué se respalda:** solo la base de PostgreSQL. **Los objetos de Garage (fotos, logos y PDF) todavía no tienen respaldo**: si se pierde el volumen, se pierden. Tampoco se respaldan las colas de Valkey ni los roles y sus claves: el primer arranque de PostgreSQL crea los roles con las claves del `.env`, así que **guarda también el `.env`** (cifrado).
- Un respaldo recibe su nombre final solo si `pg_dump` terminó bien y `pg_restore` pudo leer el archivo completo; si algo falla, el comando termina con error y no deja un archivo que parezca válido. Junto a cada uno queda su `.sha256`. Si el proceso se mata a la fuerza (`kill -9`, corte de energía) puede quedar un archivo oculto `.partial`, que se puede borrar.
- **Retención**, después de cada respaldo exitoso: el último de cada uno de los 7 días más recientes que tengan respaldo, más el último de cada una de las 4 semanas anteriores a esos días. Solo borra archivos del mismo proyecto de Compose y la misma base. Días y semanas se cuentan en UTC.
- La carpeta `./backups` está en `.gitignore`; `BACKUP_DIR` la cambia (una carpeta que ya existía conserva sus permisos). En Linux, `./backups` queda en `700` y los archivos en `600`; Windows ignora esos permisos. Contienen los datos de todos los negocios: guarda una copia **cifrada fuera del VPS** (ningún script la hace todavía).
- Cron en el VPS: `15 3 * * * cd /srv/erp-tiendas && sh infra/scripts/backup.sh >>/var/log/erp-backup.log 2>&1`.
- Restaurar sin `--overwrite-live` es la forma de **probar un respaldo**: crea un proyecto de Compose temporal con los roles de `infra/postgres/init/`, restaura, comprueba roles, dueños, permisos de la base y RLS, muestra las filas por tabla y lo borra.
- `--overwrite-live` hace primero esa verificación y exige el nombre exacto del proyecto y la base. Antes hay que detener las apps (`docker compose -f compose.yaml -f compose.prod.yaml stop api workers`, y `pnpm dev` si está corriendo). La base anterior no se borra: queda renombrada como `<base>_before_restore_<fecha>` (ocupa disco hasta que la elimines) y, si la restauración falla, vuelve sola. Si el equipo se apaga a mitad, esa base sigue ahí y hay que renombrarla a mano.
- Respaldo y restauración entran a PostgreSQL por el socket local, dentro del contenedor: no necesitan abrir el superusuario a la red.
- En un servidor nuevo: copia el `.env`, levanta solo `postgres` (con el volumen vacío) y usa `--overwrite-live`.

## Calidad

Comandos disponibles hoy:

```bash
bun run lint && bun run format:check && bun run typecheck && bun run test && bun run build
bun run test:int   # pruebas de integración con Testcontainers: Docker debe estar en marcha
bun run audit:prod # avisos de seguridad de las dependencias de producción: usa la red
```

`bun run test` no usa Docker. `bun run test:int` crea y elimina sus propios contenedores (las mismas imágenes de `compose.yaml`, en puertos libres) sin tocar tu entorno local; en CI las corre el trabajo `integration`. En Windows no se puede enviar `SIGTERM` a otro proceso, así que allí la señal se simula; en Linux es la real.

La web usa los paquetes compartidos compilados. `bun run dev`, `build`, `typecheck` y `test` los compilan solos; si ejecutas un comando de un solo paquete (por ejemplo `bun run --filter @app/web test`) en una copia recién clonada, corre antes `bun run build:packages`.

Los demás comandos de `CLAUDE.md` (datos de demostración y despliegue) se crean en las tareas que los necesitan.

## Auditoría de dependencias

`bun run audit:prod` revisa las dependencias de producción (`bun audit --prod --json`) y es lo mismo que corre el trabajo `audit` de CI. **Envía la lista de paquetes y versiones al registro de npm** (comportamiento aprobado el 2026-12-03).

| Salida | Significa | Qué hacer |
| ------ | --------- | --------- |
| 0 | Sin avisos que bloqueen | Nada |
| 1 | Hay avisos `moderate`, `high` o `critical` | Actualizar la dependencia o, sin arreglo, registrar una excepción |
| 2 | **No se pudo comprobar** (registro caído o `infra/audit-ignore.json` mal escrito) | Leer el mensaje; si es la red, repetir el trabajo. No dice nada sobre las dependencias |

**Umbral: `moderate`.** El árbol de producción está limpio, así que exigirlo no cuesta nada hoy; el sistema guarda datos personales de varios negocios y corre en un solo VPS, donde una denegación de servicio, que suele ser `moderate`, ya importa. `low` e `info` se listan sin romper. Si falla el registro, no se aprueba: en `main` tampoco se publican imágenes, porque `publish` depende de `audit`.

**Límites.** No revisa `devDependencies`, aunque algunas terminan dentro de la imagen de la web (`nitro`, por ejemplo); tampoco las imágenes base ni las de terceros. CI solo corre con un push o un pull request: un aviso nuevo no se ve hasta entonces. `bun audit` (con desarrollo) sirve para revisarlas a mano.

### Un aviso sin arreglo

1. Confirmar que no hay versión corregida, ni un `override` razonable, ni reemplazo, y analizar si el código afectado es alcanzable.
2. Agregar una excepción en [infra/audit-ignore.json](infra/audit-ignore.json), en un pull request que apruebe otra persona:

```json
[
  {
    "id": "GHSA-xxxx-xxxx-xxxx",
    "package": "nombre-del-paquete",
    "reason": "Sin versión corregida; la función afectada no se usa.",
    "reviewedBy": "quien la aprueba",
    "expiresOn": "2027-01-31"
  }
]
```

- Todos los campos son obligatorios y `expiresOn` queda como máximo a 90 días. Vale solo para ese aviso en ese paquete.
- Cada ejecución imprime las excepciones usadas. Vencida, el aviso vuelve a romper la construcción; si el aviso desaparece, se pide quitarla.
- No usar `pnpm audit --ignore`, `--ignore-unfixable`, `--ignore-registry-errors` ni `auditConfig`: ocultan avisos sin motivo ni plazo (`--ignore` además modifica `pnpm-workspace.yaml`).

## Integración continua

El flujo está en [.github/workflows/ci.yml](.github/workflows/ci.yml).

| Cuándo | Qué hace |
| ------ | -------- |
| Pull requests y push a `develop` | Calidad, auditoría de dependencias, pruebas de integración, de punta a punta y construcción de las imágenes `amd64` y `arm64`, sin publicarlas |
| Push a `main` | Calidad, auditoría de dependencias, pruebas de integración y de punta a punta y, si pasan, publicación de las imágenes en GHCR |

**Configuración del repositorio (la hace su dueño, una vez):** en *Settings → Secrets and variables → Actions → Variables*, crear la variable `VITE_APP_URL` con la dirección pública de la app: `https://<dominio>`, sin ruta ni barra final. Queda dentro de la imagen de la web, así que no es un secreto y cambiar de dominio exige publicar otra imagen. Sin ella, el trabajo `publish-config` falla en `main` y no se publica ninguna imagen. No hace falta crear secretos: se usa `GITHUB_TOKEN`.

- Las imágenes quedan como `ghcr.io/<dueño>/<repositorio>/<app>:<SHA completo del commit>`, en minúsculas y sin etiqueta `latest`. En el VPS, `IMAGE_PREFIX` es la parte anterior a `/<app>` e `IMAGE_TAG` es el SHA. Si los paquetes son privados, el VPS necesitará `docker login ghcr.io` con un token de solo lectura (`read:packages`).
- Si la publicación falla a medias, puede que un commit solo tenga algunas de sus imágenes: antes de desplegarlo, el flujo debe estar completo en verde.
- El trabajo `e2e` genera su propio `.env`, levanta el stack de producción local (imágenes `amd64`) y corre `pnpm test:web`. No usa secretos del repositorio ni sube las trazas.
- Las acciones van fijadas al SHA de su versión, y las imágenes de QEMU y BuildKit, por versión y digest. Al actualizarlas, comprueba el SHA en el repositorio oficial con `git ls-remote`.
- Al subir una imagen de `compose.yaml`, cambia también `images.ts` en las pruebas de la api y de los workers; `pnpm test` falla si difieren.

## Ramas y pull requests

| Rama | Para qué |
| ---- | -------- |
| `main` | Lo que está en producción. Solo recibe pull requests desde `develop` |
| `develop` | Integración del trabajo diario |
| `feat/…`, `fix/…`, `chore/…`, `docs/…`, `infra/…` | Una tarea. Salen de `develop` y vuelven por pull request |

```bash
git switch develop && git pull
git switch -c feat/t1-1-shared-rules
```

- Commits con [Conventional Commits](https://www.conventionalcommits.org/es/), en inglés: `feat(auth): rotate refresh tokens`.
- Un pull request por tarea. En la descripción: la tarea, qué cambia, cómo se probó y qué queda pendiente.
- Antes de integrar: comandos de calidad en verde y aprobación de otra persona.
- Revisa con especial cuidado la seguridad de los cambios en sesiones, invitaciones, PIN, permisos, RLS, datos personales, archivos o dependencias nuevas.
- No se sube ningún `.env` ni secretos.

## Decisiones

Si una tarea necesita algo de «Open decisions» en `CLAUDE.md`, detente y pregunta. Al decidirlo, actualiza `CLAUDE.md` y `docs/PRODUCT.md` en el mismo pull request.
