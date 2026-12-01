# Cómo colaborar

## Antes de empezar

Lee en este orden:

1. [CLAUDE.md](CLAUDE.md): stack y reglas de negocio.
2. [docs/PRODUCT.md](docs/PRODUCT.md): alcance y modelo de datos.
3. [ROADMAP.md](ROADMAP.md) y el archivo de la fase en `docs/tasks/`: qué hay que hacer.
4. [apps/web/AGENTS.md](apps/web/AGENTS.md): si vas a tocar pantallas.

## Tomar una tarea

1. Anota tu nombre en la columna «Persona» del archivo de la fase.
2. Revisa de qué tareas depende: deben estar integradas.
3. Trabaja solo en esa tarea y, en el mismo pull request, actualiza su estado.

Cada quien usa las herramientas de IA como prefiera. Quien abre el pull request responde por el resultado.

## Preparar el equipo

Requisitos: Node 24, pnpm 12 y Docker con Compose. En Windows, ejecuta `env:init` e `infra:init` desde **Git Bash**: necesitan `sh`, que PowerShell y CMD no tienen.

```bash
pnpm install
pnpm env:init   # crea .env con secretos aleatorios; no sobrescribe uno existente
pnpm infra:up   # PostgreSQL, Valkey, Garage y Mailpit; espera a que estén sanos
pnpm infra:init # Garage: layout, clave y buckets (se puede repetir)
pnpm db:migrate # aplica las migraciones como erp_owner (se puede repetir)
pnpm dev        # web (:3100), api (:3000) y workers (salud en :3001/health)
pnpm infra:down # detiene los contenedores y conserva los datos
```

La plantilla de interfaz todavía no usa la infraestructura: para verla basta con `pnpm install` y `pnpm dev`. La api y los workers sí la necesitan: sin `.env` registran qué les falta y la web funciona igual.

- `GET /api/health` responde 200 si PostgreSQL y Valkey contestan y 503 si no; el motivo queda en el log. En desarrollo la web reenvía `/api` a la api, así que también sirve http://localhost:3100/api/health. Para otra dirección, define `API_INTERNAL_URL` en la terminal (la web no la lee desde `.env`).
- La api y el paso de migraciones leen del `.env` **solo sus variables**: la api nunca recibe `DATABASE_URL_MIGRATIONS` ni las claves de otros roles. Una variable ya definida en la terminal tiene prioridad. Si cambias `.env`, reinicia `pnpm dev`.
- La api usa el puerto 3000; se cambia con `API_PORT` (y entonces también `API_INTERNAL_URL` para la web).
- Cómo escribir una migración: [apps/api/src/infra/database/migrations](apps/api/src/infra/database/migrations/README.md).

- Con la infraestructura y la base migrada (`pnpm db:migrate`), crea el primer operador con `pnpm platform:create <email>` y un negocio con `pnpm business:create "<nombre>" <email-del-dueño> [--operator <email>]` (sin `--operator` debe haber exactamente un operador activo). Los enlaces llegan a Mailpit si los workers están corriendo. En el stack en Docker, los mismos comandos se ejecutan en el contenedor de la api: `docker compose -f compose.yaml -f compose.prod.yaml [-f compose.local.yaml] exec api node --enable-source-maps dist/cli/platform-create.js <email>` (y `dist/cli/business-create.js`).
- Los puertos solo escuchan en `127.0.0.1`: PostgreSQL 5432, Valkey 6379, Garage 3900 (S3) y 3902 (bucket público), Mailpit 1025 (SMTP) y [8025](http://localhost:8025) (correos). Deben estar libres.
- El proyecto de Compose se llama `erp-tiendas`, igual que el de la versión anterior. Si la ejecutaste en tu equipo, respalda lo que necesites y elimina antes sus contenedores y volúmenes.
- Los volúmenes guardan las claves con las que se crearon. **No borres `.env` si quieres conservar los datos**: con claves nuevas, los volúmenes antiguos dejan de aceptar las conexiones.
- Los roles de la base se crean solo en el primer arranque (volumen vacío). Si cambias `infra/postgres/init/`, o ese primer arranque falla (PostgreSQL queda `unhealthy`), hay que recrear los volúmenes. Para borrar **todos los datos locales** de este proyecto: `docker compose -f compose.yaml -f compose.dev.yaml down -v`.
- Para probar desde cero sin tocar tus datos, detén tu entorno (`pnpm infra:down`) y usa otro nombre de proyecto: `export COMPOSE_PROJECT_NAME=erp-prueba` antes de `infra:up` e `infra:init`. Al terminar, `down -v` en esa misma terminal borra solo ese proyecto.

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
- Después de actualizar a esta versión, el próximo `pnpm infra:up` recrea los contenedores en las redes nuevas; los volúmenes y sus datos se conservan. La red anterior (`erp-tiendas_default`) queda sin uso y se puede borrar con `docker network rm erp-tiendas_default`.

## Prueba de humo

Con el stack de producción local arriba (`stack:up` y, con volúmenes nuevos, `stack:init`):

```bash
pnpm smoke                          # contra https://localhost, con las pruebas de escritura
pnpm smoke --read-only              # no cambia nada
pnpm smoke https://erp.example.cl   # otro destino: solo lectura
SMOKE_DOCKER=required pnpm smoke https://erp.example.cl   # en el VPS
```

- Comprueba que cada servicio esté sano y `migrate` haya terminado bien; que solo Caddy publique puertos (en `localhost` se admite además Mailpit, solo en `127.0.0.1:8025`); que los roles de la base no sean superusuarios ni tengan `BYPASSRLS`, que `erp_app` y `erp_platform` no sean dueños de nada y que toda tabla con `business_id` tenga RLS forzada con política; la redirección a HTTPS, la web, `/healthz` y `/api/health`; que S3 rechace pedidos anónimos y que `media.` no entregue el bucket privado.
- Las pruebas de escritura suben y descargan objetos con URL firmadas (y los borran) y encolan un ping en los workers (y lo eliminan). Nunca crean usuarios ni envían correos. En Valkey quedan las claves propias de la cola `system-ping` (contador, metadatos y eventos). Solo se activan solas si la URL **y** el stack son `localhost`; en otro destino hay que pedirlas con `--allow-writes` y ejecutar en el equipo del stack.
- Termina con código 1 si algo falla (2 si el uso es incorrecto) y no imprime secretos.
- Las comprobaciones de contenedores, base y buckets necesitan Docker y el stack en el mismo equipo. En `localhost` son obligatorias. En otro destino aparecen como `skip` si no se pueden hacer: en el VPS usa `SMOKE_DOCKER=required` para que eso sea un fallo. Con otro destino también falla si encuentra un contenedor de Mailpit, y el certificado TLS debe ser válido.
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
- En un servidor nuevo: copia el `.env`, levanta solo `postgres` (con el volumen vacío) y usa `--overwrite-live`.

## Calidad

Comandos disponibles hoy:

```bash
pnpm lint && pnpm format:check && pnpm typecheck && pnpm test && pnpm build
pnpm test:int   # pruebas de integración con Testcontainers: Docker debe estar en marcha
```

`pnpm test` no usa Docker. `pnpm test:int` crea y elimina sus propios contenedores (las mismas imágenes de `compose.yaml`, en puertos libres) sin tocar tu entorno local; en CI las corre el trabajo `integration`. En Windows no se puede enviar `SIGTERM` a otro proceso, así que allí la señal se simula; en Linux es la real.

La web usa los paquetes compartidos compilados. `pnpm dev`, `build`, `typecheck` y `test` los compilan solos; si ejecutas un comando de un solo paquete (por ejemplo `pnpm --filter @app/web test`) en una copia recién clonada, corre antes `pnpm build:packages`.

Los demás comandos de `CLAUDE.md` (datos de demostración y despliegue) se crean en las tareas que los necesitan.

## Integración continua

El flujo está en [.github/workflows/ci.yml](.github/workflows/ci.yml).

| Cuándo | Qué hace |
| ------ | -------- |
| Pull requests y push a `develop` | Calidad, pruebas de integración, de punta a punta y construcción de las imágenes `amd64` y `arm64`, sin publicarlas |
| Push a `main` | Calidad, pruebas de integración y de punta a punta y, si pasan, publicación de las imágenes en GHCR |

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
