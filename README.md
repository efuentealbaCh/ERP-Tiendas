# ERP-Tiendas

ERP para pequeños negocios en Chile. Un mismo sistema cubre a los que venden productos (minimarkets, almacenes, botillerías) y a los que venden tiempo (salones de uñas, barberías, gimnasios, consultas), con módulos que cada negocio activa según su rubro.

## Módulos

| Módulo | Para qué sirve |
| ------ | -------------- |
| **Inventario** | Stock por local, movimientos inmutables (kardex), conteos, mermas, alertas de stock bajo |
| **Caja / punto de venta** | Apertura y arqueo de caja, ventas con pago mixto, redondeo del efectivo, anulaciones y devoluciones |
| **Agenda** | Profesionales y salas con horario, reservas sin doble agendamiento, reserva en línea, cobro por caja |
| Catálogo | Productos (código de barras, venta por peso) y servicios (duración y precio) |
| Clientes, compras y proveedores | Historial de clientes, recepción de mercadería con costo promedio |
| Usuarios, roles y reportes | Permisos por rol y local, cierre de caja, ventas, márgenes, exportación CSV |

Un minimarket usa catálogo + inventario + caja; un salón de uñas usa catálogo + agenda + caja; un negocio mixto puede combinar ambos.

## Stack objetivo

El proyecto adopta el stack de Munch-Mate:

| Capa | Tecnología |
| ---- | ---------- |
| Frontend web | TanStack Start (Vite + Nitro), Tailwind CSS v4, shadcn/ui |
| Escritorio | Electron (app de caja: impresora, lector de código de barras, cajón de dinero) |
| API | Effect + Express, REST + Socket.IO |
| Tareas asíncronas | BullMQ sobre Valkey |
| Base de datos | PostgreSQL |
| Archivos | Garage (compatible con S3) |
| Proxy y HTTPS | Caddy |
| Despliegue | Docker Compose en un VPS, secretos con SOPS + age |
| Lenguaje y monorepo | TypeScript estricto, pnpm workspaces, Node 24 |
| Tests | Jest, Testcontainers, Supertest, Vitest, Playwright |

## Estado actual

El código de este repositorio todavía usa el stack inicial: **NestJS + TypeORM** en el backend (`src/`) y **React + Vite** en el frontend (`frontend/`), con PostgreSQL y Redis en Docker. Ya funcionan autenticación, usuarios y roles, configuración del negocio y el CRUD de categorías y productos; inventario, ventas, caja, compras y agenda tienen sus entidades pero falta la lógica. El avance detallado está en [ROADMAP.md](ROADMAP.md).

La migración al stack objetivo se hará módulo a módulo, conservando las funcionalidades ya construidas.

## Levantar el proyecto (stack actual)

Requisitos: Node 24, Docker y Docker Compose.

```bash
cp .env.example .env              # completar los valores
docker compose up -d postgres redis
npm install
npm run migration:run
npm run start:dev                 # API en http://localhost:3000

cd frontend
cp .env.example .env
npm install
npm run dev                       # web en http://localhost:5173
```

También se puede levantar todo con `docker compose up -d`.

## Forma de trabajo

- `main` refleja lo que está en producción y solo recibe cambios por pull request.
- El trabajo diario se hace en ramas cortas (`feat/`, `fix/`, `chore/`, `docs/`, `infra/`) que se fusionan por pull request.
- Commits con [Conventional Commits](https://www.conventionalcommits.org/es/) (`feat(caja): arqueo de turno`).

## Documentación

- [CLAUDE.md](CLAUDE.md): stack, arquitectura, reglas de negocio y convenciones (fuente de verdad para el desarrollo).
- [ROADMAP.md](ROADMAP.md): tareas pendientes por fase.

## Licencia

[MIT](LICENSE)
