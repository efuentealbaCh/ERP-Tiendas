# Fase 8: clases, membresías y consumo de insumos

**Estado: pendiente.**

**Resultado:** un gimnasio o taller publica clases con cupo y vende membresías; los servicios descuentan sus insumos del inventario.

**Depende de:** las fases 3, 4 y 6. Reglas: «Agenda» (Group classes) e «Inventory» (Service consumption) en [CLAUDE.md](../../CLAUDE.md). Criterios comunes: [README.md](README.md).

`CLAUDE.md` define esta fase con menos detalle que las anteriores: **T8.0 tiene que completar las reglas antes de programar.**

## Decisiones pendientes (se cierran en T8.0)

| Tema | Pregunta |
| ---- | -------- |
| Clases y citas | Una clase usa un recurso: ¿cómo se impide que choque con una cita? La restricción de exclusión actual no cruza tablas |
| Recurrencia | ¿Las clases se repiten cada semana? ¿Qué pasa al editar una serie? |
| Inscripciones | ¿Estados, lista de espera, asistencia y plazo para cancelar? |
| Consumo de clases | ¿La clase se descuenta al inscribirse o al asistir? ¿Se devuelve al cancelar? |
| Membresías | ¿Vigencia desde la compra o desde el primer uso? ¿Congelar, renovar? ¿Qué pasa si se anula o devuelve la venta? |
| Reserva en línea | ¿El público se inscribe en clases? |
| Recetas | ¿Se puede ajustar lo consumido en una cita? ¿Funciona sin el módulo `inventory`? |

## Tareas

| Tarea | Depende de | Persona |
| ----- | ---------- | ------- |
| T8.0 Diseño de la fase | Fases 3, 4 y 6 |  |
| T8.1 Clases con cupo | T8.0 |  |
| T8.2 Planes y membresías | T8.0 |  |
| T8.3 Inscripciones y consumo de membresías | T8.1, T8.2 |  |
| T8.4 Consumo de insumos | T8.0 |  |
| T8.5 Pantallas | T8.3, T8.4 |  |
| T8.6 Cierre de la fase | T8.5 |  |

## Orden y trabajo en paralelo

| Ola | En paralelo |
| --- | ----------- |
| 1 | T8.0 |
| 2 | T8.1, T8.2 y T8.4 |
| 3 | T8.3 |
| 4 | T8.5 |
| 5 | T8.6 |

## Detalle

- [ ] **T8.0 Diseño.** `docs/design/phase-8.md`; actualiza `CLAUDE.md` y `PRODUCT.md` con las reglas que falten.
  - Listo cuando: una persona lo aprueba.
- [ ] **T8.1 Clases.** `class_sessions` (bloque en un recurso, con cupo) y `class_bookings`; el cupo se garantiza con una inserción condicional (409 `CLASS_FULL`).
  - Listo cuando: dos inscripciones simultáneas al último cupo dejan una.
- [ ] **T8.2 Planes y membresías.** `membership_plans` y `customer_memberships` (vigencia y número de clases opcional). Ojo: `memberships` ya es la tabla del equipo del negocio. Se venden por la caja.
  - Listo cuando: la venta crea la membresía en su transacción, sin duplicarla al reintentar.
- [ ] **T8.3 Consumo de membresías.** Las inscripciones descuentan según lo decidido.
  - Listo cuando: no se consumen más clases que las del plan, ni con solicitudes simultáneas, ni con una membresía vencida (fechas del local).
- [ ] **T8.4 Consumo de insumos.** Receta de productos por servicio. Completar la cita descuenta (`service_consumption`); reabrirla devuelve **exactamente** lo descontado, aunque la receta haya cambiado. «Reabrir» no está en la máquina de estados de T6.1: se agrega aquí.
  - Listo cuando: completar y reabrir varias veces deja el stock exacto.
- [ ] **T8.5 Pantallas.** Clases, inscripciones, planes, membresías y recetas.
  - Listo cuando: los flujos se hacen desde la web.
- [ ] **T8.6 Cierre.** `seed:demo` con un gimnasio, Playwright, humo, revisión y auditoría.
  - Listo cuando: todo en verde y sin hallazgos graves abiertos.
