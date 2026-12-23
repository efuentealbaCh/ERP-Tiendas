# ERP-Tiendas

ERP para pequeños negocios en Chile. Un mismo sistema cubre a los que venden productos (minimarkets, almacenes, botillerías) y a los que venden tiempo (salones de uñas, barberías, gimnasios, consultas), con módulos que cada negocio activa según su rubro.

## Módulos

| Módulo | Para qué sirve |
| ------ | -------------- |
| **Inventario** | Stock por local, movimientos inmutables (kardex), conteos, mermas, alertas de stock bajo |
| **Caja / punto de venta** | Apertura y arqueo de caja, ventas con pago mixto, descuentos autorizados, fiado, redondeo del efectivo, anulaciones y devoluciones |
| **Agenda** | Profesionales y salas con horario, reservas sin doble agendamiento, trabajos de varias sesiones, señas, reserva en línea, cobro por caja |
| Catálogo | Productos (código de barras, venta por peso) y servicios (duración y precio) |
| Clientes, compras y proveedores | Historial de clientes, recepción de mercadería con costo promedio |
| Usuarios, roles y reportes | Permisos por rol y local, cierre de caja, ventas, márgenes, exportación CSV |

Un minimarket usa catálogo + inventario + caja; un salón de uñas usa catálogo + agenda + caja; un negocio mixto puede combinar ambos.

## Stack objetivo

El proyecto adopta el stack de Munch-Mate:

| Capa | Tecnología |
| ---- | ---------- |
| Frontend web | TanStack Start (Vite + Nitro), Tailwind CSS v4, shadcn/ui, Better Auth |
| API | Effect v4 + Express + Drizzle ORM + Better Auth, REST + Socket.IO |
| Tareas asíncronas | BullMQ sobre Valkey |
| Base de datos | PostgreSQL (RLS + Drizzle ORM) |
| Archivos | Garage (compatible con S3) |
| Proxy y HTTPS | Caddy |
| Despliegue | Docker Compose en un VPS, secretos con SOPS + age |
| Lenguaje y monorepo | TypeScript estricto (ESM puro), Bun workspaces (Bun 1.4), Zod compartido |
| Tests | `bun:test`, Testcontainers, Vitest, Playwright |

## Estado actual

El proyecto partió desde cero sobre el stack objetivo. La [fase 0](docs/tasks/phase-0.md) está terminada y la [fase 1](docs/tasks/phase-1.md) (acceso, negocios, locales y miembros) está terminada. Todas las pantallas leen datos reales de la api; inventario, agenda y clientes son **de solo lectura** y la caja todavía no guarda ventas. La versión inicial (NestJS + React) queda en el historial de git (commit `51fcedb`).

```bash
bun install
bun run dev:setup   # infraestructura, migraciones y cuentas de prueba (con el .env creado)
bun run dev         # web en http://localhost:3100; entra sola, con un selector de rol (ver CONTRIBUTING.md)
```

- Un `.env` creado antes de T1.7 necesita además `SMTP_HOST`, `SMTP_PORT` y `MAIL_FROM` (ver [Preparar el equipo](CONTRIBUTING.md#preparar-el-equipo)).
- No hay registro público: el primer operador y los negocios se crean por comando, en el equipo o en Docker, con `--operator` (ver [Primer operador y primer negocio](CONTRIBUTING.md#primer-operador-y-primer-negocio)).

## Forma de trabajo

- `main` refleja lo que está en producción y solo recibe pull requests desde `develop`.
- El trabajo diario se hace en ramas cortas (`feat/`, `fix/`, `chore/`, `docs/`, `infra/`) que salen de `develop` y vuelven por pull request.
- Detalle en [CONTRIBUTING.md](CONTRIBUTING.md).
- Commits con [Conventional Commits](https://www.conventionalcommits.org/es/) (`feat(pos): register cash close`).

## Documentación

- [CLAUDE.md](CLAUDE.md): stack, arquitectura, reglas de negocio y convenciones.
- [docs/PRODUCT.md](docs/PRODUCT.md): alcance y modelo de datos.
- [ROADMAP.md](ROADMAP.md): fases y tareas.
- [CONTRIBUTING.md](CONTRIBUTING.md): cómo colaborar y tomar tareas.
- [apps/web/AGENTS.md](apps/web/AGENTS.md): guía de la interfaz: rutas, piezas compartidas y diseño.

## Licencia

[MIT](LICENSE)
