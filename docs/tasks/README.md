# Tareas por fase

Un archivo por fase. El orden y el estado general están en [ROADMAP.md](../../ROADMAP.md); las reglas de producto, en [CLAUDE.md](../../CLAUDE.md) y [PRODUCT.md](../PRODUCT.md). **Estos archivos reparten el trabajo, no reemplazan las reglas:** si algo se contradice, manda `CLAUDE.md` y hay que preguntar antes de programar.

| Archivo | Alcance | Depende de |
| ------- | ------- | ---------- |
| [phase-0.md](phase-0.md) | Fundamentos | Terminada |
| [phase-1.md](phase-1.md) | Acceso, negocios, locales y miembros | Terminada, con hallazgos abiertos |
| [phase-2.md](phase-2.md) | Catálogo | Fase 1 |
| [phase-3.md](phase-3.md) | Inventario y tiempo real | Fase 2 |
| [phase-4.md](phase-4.md) | Caja, descuentos y fiado | Fase 3 |
| [phase-5.md](phase-5.md) | Compras y traslados | Fases 3 y 4 |
| [phase-6.md](phase-6.md) | Agenda, trabajos y señas | Fases 2 y 4 |
| [phase-7.md](phase-7.md) | Reserva en línea, clientes y reportes | Fases 4, 5 y 6 |
| [phase-8.md](phase-8.md) | Clases, membresías y consumo de insumos | Fases 3, 4 y 6 |
| [later.md](later.md) | Sin fecha y trabajo previo al despliegue | — |

Las fases 2 a 8 están escritas **como punto de partida**. La primera tarea de cada una (`T<n>.0`, diseño) las revisa contra lo ya construido y puede dividir, juntar o corregir tareas. El cambio se anota en el mismo pull request.

## Cómo tomar una tarea

1. Anota tu nombre en la columna «Persona».
2. Comprueba que sus dependencias estén integradas en `develop`.
3. Crea tu rama desde `develop` actualizado: `feat/t2-1-catalog-rules` (también `fix/`, `chore/`, `docs/`, `infra/`).
4. Un pull request por tarea, hacia `develop`. Describe la tarea, qué cambia, cómo se probó y qué queda pendiente.
5. En ese pull request marca la tarea y agrega una nota «Hecho:» con lo que necesita saber quien siga.

Preparación del equipo, ramas y CI: [CONTRIBUTING.md](../../CONTRIBUTING.md).

## Cuándo una tarea está terminada

Aplica a todas las fases; las tareas no lo repiten.

- **Controles en verde:** `pnpm lint`, `format:check`, `typecheck`, `test`, `build` y `test:int`; en CI, además, el trabajo `e2e`.
- **Reglas compartidas:** precios, impuestos, redondeo, disponibilidad, estados y permisos viven en `@app/utils` como funciones puras. Dinero, impuestos, redondeo, RUT, códigos de barras, disponibilidad y máquinas de estado apuntan al 100 % de cobertura; el resto de la lógica, al 80 % como mínimo.
- **Tabla de un negocio:** `business_id` (y `store_id` si es de un local, con clave foránea compuesta), RLS activada, forzada y con política **en la misma migración**, y permisos concedidos uno a uno. Guía: [migraciones](../../apps/api/src/infra/database/migrations/README.md). Se actualizan `verify-database.sql` y las pruebas de permisos.
- **Ruta de un negocio:** declara su política `business` (rol, local y módulo), escribe dentro de `BusinessAccessService.write` y filtra por `business_id` en el repositorio. Su caso de aislamiento se agrega a `apps/api/test/support/business-route-cases.ts`; sin él, `pnpm test` falla. Los ids que viajan en el cuerpo se declaran en `foreignInBody`.
- **Auditoría:** todo cambio de la lista «Audit log» de `CLAUDE.md` se registra en la misma transacción. Las acciones y campos permitidos nuevos van en `packages/types/src/audit.ts`.
- **Texto libre:** `cleanLine` o `cleanText` antes de validar. Nombres únicos con `nameKey()`.
- **Concurrencia:** cada regla que dos personas puedan romper a la vez tiene una prueba con la carrera forzada.
- **Colas:** `jobId` determinista y el procesador probado dos veces con el mismo trabajo.
- **Pantallas:** según [apps/web/AGENTS.md](../../apps/web/AGENTS.md): español de Chile, 360 px, teclado y sin romper la CSP. Se borran los datos de ejemplo que se reemplacen.
- **Cierre de fase:** el humo y Playwright cubren el flujo nuevo, hay revisión de código y auditoría de seguridad sin hallazgos graves abiertos, y se actualizan `ROADMAP.md`, `docs/PRODUCT.md` y `CLAUDE.md` en lo que haya cambiado.

## Decisiones

Las tareas marcadas **«Requiere decisión»** no se empiezan sin ella. Cada archivo las lista arriba. Al decidir, se actualizan `CLAUDE.md` y `docs/PRODUCT.md` en el mismo pull request. Una recomendación escrita en estos archivos **no es una decisión**.

## Piezas que aún no existen

`CLAUDE.md` las describe, pero al terminar la fase 1 no estaban en el código. Donde `CLAUDE.md` no fija la fase, la asignación es **propuesta**.

| Pieza | Tarea | Asignación |
| ----- | ----- | ---------- |
| Acceso de la api a Garage y procesamiento de imágenes | T2.5a | Fase de las fotos |
| Gateway Socket.IO, adaptador de Valkey y emisor de los workers | T3.3 | Propuesta |
| Cola `notif` y avisos push (VAPID) | T3.5 | Propuesta |
| Cola `pdf` y PDF en el bucket privado | T4.9 | Propuesta |
| `pnpm seed:demo` | T4.11 | Propuesta: primer momento con catálogo, stock y caja |
| `pnpm test:e2e` (`CLAUDE.md` lo pide antes de desplegar; hoy esas pruebas corren dentro de `test:int`) | [later.md](later.md) | Sin fase |
| `infra/scripts/deploy.sh` | [later.md](later.md) | Antes del primer despliegue |
