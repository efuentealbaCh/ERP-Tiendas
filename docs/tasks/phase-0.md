# Fase 0: fundamentos

**Resultado:** monorepo que levanta en Docker, con comprobaciones de salud, CI y prueba de humo. Todavía sin lógica de negocio.

Cada tarea es un pull request pequeño. Las versiones fijadas en `CLAUDE.md` y las notas de «Toolchain» se **verifican al instalar**. Cómo tomar una tarea: [CONTRIBUTING.md](../../CONTRIBUTING.md).

## Tareas

| Tarea | Estado | Depende de | Persona |
| ----- | ------ | ---------- | ------- |
| T0.1 Monorepo base | En revisión | — | — |
| T0.2 Paquetes compartidos | Parcial | T0.1 |  |
| T0.3 Infraestructura local | En revisión | T0.1 | — |
| T0.4 API mínima | Pendiente | T0.2, T0.3 |  |
| T0.5 Workers mínimos | Pendiente | T0.2, T0.3 |  |
| T0.6 Web mínima y plantilla | En revisión | T0.1 | — |
| T0.7 Stack de producción local | Pendiente | T0.4, T0.5 |  |
| T0.8 CI | Parcial | T0.7 |  |
| T0.9 Humo y respaldo | Pendiente | T0.7 |  |

## Orden y trabajo en paralelo

| Ola | En paralelo |
| --- | ----------- |
| 1 | T0.2 y T0.3 |
| 2 | T0.4 y T0.5 |
| 3 | T0.7 |
| 4 | T0.8 y T0.9 |

## Detalle

- [ ] **T0.1 Monorepo base.** pnpm workspaces, `.nvmrc` (24), TypeScript estricto, lint, formato y `.env.example`.
- [ ] **T0.2 Paquetes compartidos.** Hecho: `@app/types`, `@app/utils` con permisos, `formatClp` y `roundCashTotal`, con 100 % de cobertura. La web ya los importa como código fuente.
  - Listo cuando: además la api y los workers (CommonJS) pueden importarlos compilados.
- [ ] **T0.3 Infraestructura local.** `compose.yaml` y `compose.dev.yaml` con PostgreSQL, Valkey, Garage y Mailpit; scripts `env-init` y `garage-init`; creación de los roles `erp_owner`, `erp_app` y `erp_platform`.
  - Listo cuando: `pnpm infra:up` e `infra:init` dejan todo sano, repetir `infra:init` no falla y `erp_app` no tiene `BYPASSRLS`.
  - El proyecto de Compose es `erp-tiendas-v2`, para no tocar los volúmenes de la versión anterior. Los roles se crean en `infra/postgres/init/`, solo con el volumen de datos vacío. Verificado a mano en Windows; todavía no hay pruebas automáticas ni se ha probado el stack en un servidor Linux o `arm64`.
- [ ] **T0.4 API mínima.** Effect + Express, validación del entorno, logs con pino, paso `pnpm db:migrate` separado (como `erp_owner`), `GET /api/health`, apagado con `SIGTERM`.
  - Listo cuando: salud responde 200 con PostgreSQL y Valkey arriba, falla si cae alguno (Testcontainers) y la api no recibe la credencial de `erp_owner`.
- [ ] **T0.5 Workers mínimos.** BullMQ, salud en el puerto 3001 y un trabajo de ida y vuelta.
  - Listo cuando: una prueba encola el trabajo y se procesa; el apagado no se queda colgado con Valkey caído.
- [ ] **T0.6 Web mínima y plantilla.** TanStack Start, Tailwind v4, shadcn/ui, `/healthz` y la [plantilla de interfaz](../../apps/web/AGENTS.md).
- [ ] **T0.7 Stack de producción local.** Dockerfiles, `compose.prod.yaml`, `compose.local.yaml`, Caddy y el servicio `migrate` del que depende la api.
  - Listo cuando: `pnpm stack:up` deja todos los servicios sanos y solo Caddy publica puertos.
- [ ] **T0.8 CI.** Hecho: lint, formato, tipos, pruebas y compilación en cada pull request. Falta: pruebas de integración e imágenes `amd64` y `arm64` desde `main`.
  - Listo cuando: el flujo completo pasa en GitHub.
- [ ] **T0.9 Prueba de humo y respaldo.** `pnpm smoke` e `infra/scripts/backup.sh`.
  - Listo cuando: el humo pasa contra `https://localhost` y se restaura un respaldo en una base aislada.

**Fase terminada** cuando todas las tareas están integradas y pasan las pruebas y el humo.
