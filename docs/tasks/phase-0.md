# Fase 0: fundamentos

**Resultado:** monorepo que levanta en Docker, con comprobaciones de salud, CI y prueba de humo. Todavía sin lógica de negocio.

Cada tarea es un pull request pequeño. Las versiones fijadas en `CLAUDE.md` y las notas de «Toolchain» se **verifican al instalar**.

- [ ] **T0.1 Monorepo base.** pnpm workspaces, `.nvmrc` (24), TypeScript estricto, lint, formato y `.env.example`.
  - Listo cuando: `pnpm install`, `pnpm lint` y `pnpm typecheck` pasan.
- [ ] **T0.2 Paquetes `@app/types` y `@app/utils`.** Con Jest y una primera regla con pruebas (`roundCashTotal`).
  - Listo cuando: `pnpm test` pasa y api y web pueden importar los paquetes.
- [ ] **T0.3 Infraestructura local.** `compose.yaml` y `compose.dev.yaml` con PostgreSQL, Valkey, Garage y Mailpit; scripts `env-init` y `garage-init`.
  - Listo cuando: `pnpm infra:up` e `infra:init` dejan todo sano y repetir `infra:init` no falla.
- [ ] **T0.4 API mínima.** Effect + Express, validación del entorno, logs con pino, migraciones SQL al arrancar, `GET /api/health`, apagado con `SIGTERM`.
  - Listo cuando: salud responde 200 con PostgreSQL y Valkey arriba, y falla si cae alguno (prueba con Testcontainers).
- [ ] **T0.5 Workers mínimos.** BullMQ, salud en el puerto 3001 y un trabajo de ida y vuelta.
  - Listo cuando: una prueba encola el trabajo y se procesa; el apagado no se queda colgado con Valkey caído.
- [ ] **T0.6 Web mínima.** TanStack Start, Tailwind v4, shadcn/ui, `/healthz` y portada en español.
  - Listo cuando: compila y `/healthz` responde.
- [ ] **T0.7 Stack de producción local.** Dockerfiles, `compose.prod.yaml`, `compose.local.yaml` y Caddy.
  - Listo cuando: `pnpm stack:up` deja todos los servicios sanos y solo Caddy publica puertos.
- [ ] **T0.8 CI.** Lint, tipos y pruebas en cada push y PR; imágenes `amd64` y `arm64` desde `main`.
  - Listo cuando: el flujo pasa en GitHub.
- [ ] **T0.9 Prueba de humo y respaldo.** `pnpm smoke` y `infra/scripts/backup.sh`.
  - Listo cuando: el humo pasa contra `https://localhost` y se restaura un respaldo en una base aislada.

**Fase terminada** cuando las nueve tareas están integradas y pasan las pruebas y el humo.
