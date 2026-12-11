# Fase 7: reserva en línea, clientes y reportes

**Estado: pendiente.**

**Resultado:** el público reserva en la página del local, el negocio consulta el historial de sus clientes y cumple con sus derechos sobre datos personales, y obtiene reportes exportables.

**Depende de:** las fases 4, 5 y 6. Reglas: «Agenda» (Online booking), «Reports» y «Personal data» en [CLAUDE.md](../../CLAUDE.md). Criterios comunes: [README.md](README.md).

**Es la primera superficie pública sin sesión que crea datos.** La reserva y los reportes son independientes y pueden avanzar en paralelo.

## Decisiones pendientes (se cierran en T7.0)

| Tema | Pregunta |
| ---- | -------- |
| Slug | ¿Cómo se elige, se cambia y se reserva el slug de un local? Es una ruta sin sesión: ¿cómo se encuentra el negocio con RLS sin funciones `SECURITY DEFINER`? |
| Abuso | ¿Basta limitar por IP y teléfono o hace falta verificar el teléfono o usar captcha? |
| Identidad del cliente | ¿Una reserva con un teléfono conocido se une a ese cliente? No debe revelar datos de nadie |
| Cambios del cliente | ¿Qué puede cambiar o cancelar y hasta cuándo? |
| Privacidad | Textos de consentimiento y aviso de privacidad (requieren revisión legal) |
| Pago en línea (decisión abierta 6) | Sin pasarela: los servicios con seña no se reservan en línea |
| Reportes | ¿Cuáles se calculan al momento y cuáles se generan en PDF en la cola? |
| Exportación a contabilidad | Excel para el contador con el flujo de dinero (desde la fase 4) y los cambios de precio. ¿Qué columnas y formato pide el contador? ¿Cuánto tiempo se guarda `price_history`? |

## Tareas

| Tarea | Depende de | Persona |
| ----- | ---------- | ------- |
| T7.0 Diseño de la fase | Fase 6 |  |
| T7.1 Api de reserva en línea | T7.0 |  |
| T7.2 Página pública | T7.1 |  |
| T7.3 Historial de clientes | T7.0 |  |
| T7.4 Exportación y borrado de datos personales | T7.3 |  |
| T7.5 Reportes de caja y ventas | T7.0 |  |
| T7.6 Reportes de inventario, agenda, fiado y señas | T7.0 |  |
| T7.7 Exportación CSV | T7.5, T7.6 |  |
| T7.8 Cierre de la fase | T7.2, T7.4, T7.7 |  |

## Orden y trabajo en paralelo

| Ola | En paralelo |
| --- | ----------- |
| 1 | T7.0 |
| 2 | T7.1, T7.3, T7.5 y T7.6 |
| 3 | T7.2, T7.4 y T7.7 |
| 4 | T7.8 |

## Detalle

- [ ] **T7.0 Diseño.** `docs/design/phase-7.md`, con el modelo de amenazas de la reserva pública.
  - Listo cuando: una persona lo aprueba.
- [ ] **T7.1 Api de reserva.** Servicios y cupos libres por local; reserva con nombre y teléfono, idempotente por `clientBookingId`, `source` `online`. El cliente gestiona su cita solo con un token HMAC (`BOOKING_TOKEN_SECRET`) **que viaja en el cuerpo, nunca en la URL**. Límites por IP y teléfono. Con `requiresDeposit` no se reserva: se pide contactar al local. Negocio suspendido, local inactivo o módulo apagado no reciben reservas. La cancelación del cliente se muestra como «Cancelado por el cliente».
  - Listo cuando: la respuesta pública no expone datos de otros clientes ni del equipo, y la carrera por un cupo deja una reserva.
- [ ] **T7.2 Página pública.** `/agenda/:storeSlug`, renderizada en el servidor, en teléfono, con CSP.
  - Listo cuando: Playwright reserva y cancela sin sesión.
- [ ] **T7.3 Historial de clientes.** `/clientes`: ficha con ventas, citas, trabajos, señas y cuenta corriente, según permisos y locales.
  - Listo cuando: `/clientes` no usa `lib/demo` y con esto **no queda ninguna pantalla con datos de ejemplo**: se borra `lib/demo`.
- [ ] **T7.4 Datos personales.** Exportar los datos de un cliente y eliminarlo: con saldo o seña retenida, 409 `CUSTOMER_HAS_BALANCE`; si no, se **anonimizan** los datos personales y se conservan los libros. Revisar las copias en ventas, citas, trabajos de colas, PDF y logs. Auditado sin datos personales.
  - Listo cuando: tras borrar, una búsqueda en la base no encuentra el nombre, teléfono, correo ni RUT del cliente.
- [ ] **T7.5 Reportes de caja y ventas.** Cierres por turno y día; ventas por día, producto, categoría, método y cajero; margen con el costo copiado; descuentos por cajero y autorizador. Las ventas anuladas se cuentan pero **nunca se suman**. Fechas del local, reales y no futuras (400 `INVALID_DATE`, `FUTURE_DATE`).
  - Listo cuando: los totales cuadran con los arqueos sobre un conjunto de datos conocido, incluido un cambio de hora.
- [ ] **T7.6 Otros reportes.** Valor del inventario a costo promedio, stock bajo, ocupación y ausencias por recurso, saldos y movimientos de fiado, señas por estado.
  - Listo cuando: cada uno respeta rol y locales.
- [ ] **T7.7 CSV.** Para Excel en español: `;`, UTF-8 con BOM, montos enteros, horas locales y los textos que empiezan con `= + - @` precedidos por `'`.
  - Listo cuando: una prueba cubre la inyección en CSV y las tildes.
  - **Requisito de la fase 2 (D22, aprobado el 2026-12-11):** la exportación para contabilidad debe poder seguir el flujo de dinero y **los cambios de precio**. Los precios salen de `price_history` (solo inserción: precio, impuesto y costo del catálogo, y precios por local, con fecha y autor; [diseño de la fase 2](../design/phase-2.md), sección 3.6), no de la auditoría. El costo solo lo exporta quien tiene `catalog.cost.view`.
- [ ] **T7.8 Cierre.** Humo (la reserva no crea datos en el VPS), revisión de rendimiento de los reportes y auditoría de seguridad con foco en la reserva pública y los datos personales.
  - Listo cuando: todo en verde y sin hallazgos graves abiertos.

## Fuera de esta fase

Pago en línea, WhatsApp y SMS (sin decisión).
