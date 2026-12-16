# Roadmap

El proyecto parte desde cero sobre el stack de [CLAUDE.md](CLAUDE.md). El alcance y el modelo de datos están en [docs/PRODUCT.md](docs/PRODUCT.md).

Una tarea se marca hecha cuando tiene pruebas, su pantalla conectada (si corresponde) y revisión de código.

| Fase | Alcance | Tareas | Estado |
| ---- | ------- | ------ | ------ |
| 0 | Monorepo, Docker Compose, CI, salud, prueba de humo | [phase-0.md](docs/tasks/phase-0.md) | **Terminada** |
| 1 | Acceso, operador de plataforma, invitaciones, locales, miembros y roles, módulos, **RLS** y **auditoría** | [phase-1.md](docs/tasks/phase-1.md) | **Terminada**, con hallazgos abiertos |
| 2 | Catálogo: productos, servicios, categorías, códigos de barras, fotos | [phase-2.md](docs/tasks/phase-2.md) | **Lista**, falta probar la cámara y las fotos en teléfonos reales |
| 3 | Inventario: stock por local, movimientos, conteos, mermas, alertas | [phase-3.md](docs/tasks/phase-3.md) | **Siguiente** |
| 4 | Caja: turnos, ventas, pagos, **descuentos**, anulaciones, devoluciones, arqueo y **fiado** | [phase-4.md](docs/tasks/phase-4.md) | Pendiente |
| 5 | Compras con **fecha de vencimiento por línea**, costo promedio y traslados | [phase-5.md](docs/tasks/phase-5.md) | Pendiente |
| 6 | Agenda, **trabajos de varias sesiones**, **señas**, cobro por caja y recordatorios | [phase-6.md](docs/tasks/phase-6.md) | Pendiente |
| 7 | Reserva en línea, historial de clientes, reportes y CSV | [phase-7.md](docs/tasks/phase-7.md) | Pendiente |
| 8 | Clases grupales, membresías y consumo de insumos | [phase-8.md](docs/tasks/phase-8.md) | Pendiente |
| Después | SII, caja sin conexión, promociones, alertas y stock por lote, planes y cobro | [later.md](docs/tasks/later.md) | Sin fecha |

Las tareas de todas las fases están escritas en [docs/tasks](docs/tasks/README.md), con la forma de trabajo y los criterios comunes. Las fases pendientes son un punto de partida: su tarea de diseño las confirma o corrige antes de programar.

Antes de publicar para usuarios reales está la lista de [antes del primer despliegue](docs/tasks/later.md).
