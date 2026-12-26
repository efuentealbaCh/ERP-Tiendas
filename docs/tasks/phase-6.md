# Fase 6: agenda, trabajos y señas

**Estado: pendiente.**

**Resultado:** el negocio define recursos y horarios, agenda sin doble reserva, cobra las citas por la caja, administra señas y trabajos de varias sesiones y envía recordatorios.

**Depende de:** las fases 2 (servicios) y 4 (clientes y caja). Reglas: «Agenda» en [CLAUDE.md](../../CLAUDE.md). Criterios comunes: [README.md](README.md).

**Ya existe:** una versión mínima y de solo lectura de `appointments` para el inicio (ver «Modelo de datos» en [PRODUCT.md](../PRODUCT.md)). Esta fase la completa con una migración nueva, sin volver a crearla.

## Decisiones pendientes (se cierran en T6.0)

| Tema | Pregunta |
| ---- | -------- |
| Señas y trabajos (decisión abierta 9) | ¿Se puede repartir una seña entre ventas? ¿El trabajo se cobra por sesión o al terminar? **Hay que decidirlo antes de esta fase** |
| Datos de salud | Para consultas, hasta el nombre del servicio puede ser sensible (Ley 21.719). No hay fichas clínicas. ¿Hace falta revisión legal? |
| Recordatorios | ¿Cuántas horas antes y quién lo configura? Primero por correo; WhatsApp y SMS no tienen proveedor decidido |
| Sin módulo de caja | Las citas se pagan solo con una venta. ¿Qué ve un negocio con `agenda` y sin `pos`? |
| Horario | ¿Qué pasa con las citas ya tomadas si cambia el horario o se agrega una excepción? |

## Tareas

| Tarea | Depende de | Persona |
| ----- | ---------- | ------- |
| T6.0 Diseño de la fase | Fase 4 |  |
| T6.1 Disponibilidad y estados | T6.0 |  |
| T6.2 Recursos y horarios | T6.0 |  |
| T6.3 Citas sin doble reserva | T6.1, T6.2 |  |
| T6.4 Trabajos de varias sesiones | T6.3 |  |
| T6.5 Señas | T6.4 |  |
| T6.6 Cobro por la caja | T6.5 |  |
| T6.7 Tiempo real de la agenda | T6.3 |  |
| T6.8 Recordatorios | T6.3 |  |
| T6.9 Pantallas | T6.3 a T6.8 |  |
| T6.10 Cierre de la fase | T6.9 |  |

## Orden y trabajo en paralelo

| Ola | En paralelo |
| --- | ----------- |
| 1 | T6.0 |
| 2 | T6.1 y T6.2 |
| 3 | T6.3 |
| 4 | T6.4, T6.7 y T6.8 |
| 5 | T6.5, luego T6.6 |
| 6 | T6.9 (puede avanzar por partes) y T6.10 |

## Detalle

- [ ] **T6.0 Diseño.** `docs/design/phase-6.md`.
  - Listo cuando: una persona lo aprueba.
- [ ] **T6.1 Disponibilidad y estados.** `availableSlots()` pura: horario ∩ horario del local − excepciones − citas − márgenes, en intervalos de la duración del servicio, en la zona del local. Máquina de estados: `booked` → `confirmed` → `checked_in` → `completed`; `booked` o `confirmed` → `cancelled` o `no_show`.
  - Listo cuando: cobertura completa, **incluidos los cambios de hora de Chile**.
- [ ] **T6.2 Recursos y horarios.** `resources` (persona ligada a un miembro `professional`, sala o equipo), horario semanal desde el lunes con varios tramos, excepciones, horario de apertura del local (limita a todos los recursos; el campo se crea aquí) y `service_resources`.
  - Listo cuando: se prueban permisos, nombres únicos y que el miembro y el recurso sean del mismo negocio y local.
- [ ] **T6.3 Citas.** `appointments` con precio copiado; cliente con nombre y teléfono obligatorios (si venía solo del fiado, se le pide). `source` `staff`. **Restricción de exclusión** `btree_gist` (extensión ya instalada) sobre el rango con margen, por recurso y sin canceladas ni `no_show` (409 `SLOT_TAKEN`); definir en T6.0 cómo se incluye el margen anterior. Transiciones con actualización condicional (409 `*_CHANGED`); cancelar por el equipo exige motivo y se audita, igual que `no_show`. El profesional solo ve y gestiona **su** agenda; recepción, todas las del local. Un servicio a cotizar no se completa sin precio (409 `PRICE_REQUIRED`). Nota administrativa, nunca clínica.
  - Listo cuando: dos reservas simultáneas del mismo cupo dejan una sola, garantizado por la base.
- [ ] **T6.4 Trabajos.** `appointment_projects`: cliente, recurso persona, título, `quoted_total` opcional y estado. Sus sesiones son citas normales con el mismo cliente y recurso. Cancelar el trabajo no cancela sesiones ni resuelve señas.
  - Listo cuando: una sesión con otro cliente o recurso se rechaza también en la base o en la transacción.
- [ ] **T6.5 Señas.** `appointment_deposits`, de una cita o un trabajo (`CHECK` de al menos uno). Tomarla no es una venta; exige turno abierto, es idempotente y en efectivo crea `cash_in`. `held` → `applied`, `refunded` (motivo; en efectivo, `cash_out`) o `forfeited`. **El equipo decide cada vez**; nada es automático. Entra al arqueo y a la auditoría.
  - Listo cuando: una seña no puede resolverse dos veces a la vez y el arqueo la cuenta una vez.
- [ ] **T6.6 Cobro por la caja.** Completar crea o enlaza un cargo pendiente; la cita se paga **solo** con una venta (`appointments.saleId`). La seña se aplica entera como pago `deposit`, a una venta del mismo cliente y sin superar lo que falta. Anular la venta la devuelve a `held` (completa T4.7). `deposit` no entra dinero al turno ni cuenta para el redondeo.
  - Listo cuando: una cita no se cobra dos veces y anular restaura cita y seña.
- [ ] **T6.7 Tiempo real.** `appointment.created` y `appointment.updated`; el profesional recibe solo los suyos.
  - Listo cuando: se prueba el filtrado por profesional, local y negocio.
- [ ] **T6.8 Recordatorios.** Trabajos programados con id determinista `reminder-<appointmentId>-<kind>`, sobre las colas `schedule` y `notif` o `email`, que **vuelven a comprobar el estado y la hora** antes de enviar. Reprogramar o cancelar no deja envíos erróneos.
  - Listo cuando: repetir el trabajo no envía de más y una cita cancelada o movida no recuerda la hora antigua.
- [ ] **T6.9 Pantallas.** `/agenda` por día y recurso, recursos y horarios, ficha de cita, trabajos, señas y cobro.
  - Listo cuando: las citas se crean y cambian desde `/agenda` (hoy solo se consultan).
- [ ] **T6.10 Cierre.** `dev:seed` con el salón de uñas completo, Playwright (agendar, tomar seña, completar y cobrar), humo, revisión y auditoría.
  - Listo cuando: todo en verde y sin hallazgos graves abiertos.

## Fuera de esta fase

Reserva en línea (fase 7), consumo de insumos y clases grupales (fase 8), pago en línea de señas (decisión abierta 6: **no diseñar tablas todavía**) y fichas clínicas (fuera de alcance).
