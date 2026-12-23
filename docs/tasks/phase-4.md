# Fase 4: caja, descuentos y fiado

**Estado: pendiente.**

**Resultado:** un cajero abre su caja, vende, cobra, fía dentro del límite y cierra con arqueo; las anulaciones y devoluciones quedan autorizadas y auditadas.

**Depende de:** la fase 3. Es la fase más grande y la que mueve dinero. Reglas: «Cash register / POS», «Discounts» y «Customer credit (fiado)» en [CLAUDE.md](../../CLAUDE.md); **léelas completas antes de tomar una tarea**. Criterios comunes: [README.md](README.md).

**Ya existe:** una versión mínima y de solo lectura de `customers`, `customer_account_movements`, `sales` y `sale_lines` para el inicio (ver «Modelo de datos» en [PRODUCT.md](../PRODUCT.md)). Esta fase la completa con una migración nueva, sin volver a crearla.

## Decisiones pendientes (se cierran en T4.0)

| Tema | Pregunta |
| ---- | -------- |
| Redondeo en efectivo (decisión abierta 10) | ¿Se redondean abonos y señas en efectivo? **Hay que decidirlo antes de esta fase.** Mientras tanto se registra el monto exacto |
| SII (decisión abierta 1) | Sin decisión: solo comprobante interno. El modelo guarda `documentType` y `folio` |
| Caja sin conexión (decisión abierta 2) | Sin decisión: la venta requiere conexión. `clientSaleId` deja la puerta abierta |
| App de escritorio (decisión abierta 7) | Sin decisión: la caja es la web |
| Alcohol (decisión abierta 4) | ¿Hay reglas de horario o de producto restringido? |
| Anulación propia | `CLAUDE.md` permite anular la venta propia «dentro de N minutos». ¿Cuánto es N y quién lo configura? |
| Folio del comprobante | ¿Correlativo por negocio, local o caja? |
| PDF | ¿Qué documentos se generan en PDF en esta fase? El recibo se imprime desde el navegador |

## Antes de empezar

La caja usa equipos compartidos: deberían estar resueltos los [hallazgos abiertos de la fase 1](phase-1.md#hallazgos-abiertos-de-las-revisiones-2026-11-30) sobre cajero activo y PIN (cuentas de dueño desde un cajero activo, bloqueo de PIN ajenos). De T1.10 queda además medir argon2 con el negocio bloqueado y la ventana en que `write` no vuelve a leer la sesión.

## Tareas

| Tarea | Depende de | Persona |
| ----- | ---------- | ------- |
| T4.0 Diseño de la fase | Fase 3 |  |
| T4.1 Reglas compartidas | T4.0 |  |
| T4.2 Cajas, turnos y movimientos de efectivo | T4.0 |  |
| T4.3 Clientes básicos | T4.0 |  |
| T4.4 Ventas y pagos | T4.1, T4.2 |  |
| T4.5 Descuentos autorizados | T4.4 |  |
| T4.6 Fiado y abonos | T4.3, T4.4 |  |
| T4.7 Anulaciones y devoluciones | T4.5, T4.6 |  |
| T4.8 Arqueo y cierre | T4.7 |  |
| T4.9 Documentos y PDF | T4.8 |  |
| T4.10 Pantallas de caja | T4.4 a T4.9 |  |
| T4.11 Datos de demostración y lista de compras | T4.4 |  |
| T4.12 Cierre de la fase | T4.10, T4.11 |  |

## Orden y trabajo en paralelo

| Ola | En paralelo |
| --- | ----------- |
| 1 | T4.0 |
| 2 | T4.1, T4.2 y T4.3 |
| 3 | T4.4 |
| 4 | T4.5, T4.6 y T4.11 |
| 5 | T4.7 |
| 6 | T4.8, luego T4.9 |
| 7 | T4.10 (puede avanzar por partes) y T4.12 |

## Detalle

- [ ] **T4.0 Diseño.** `docs/design/phase-4.md`: modelo, máquinas de estado, **orden de los bloqueos** entre turno, cliente, venta y stock, idempotencia, contratos y decisiones.
  - Listo cuando: una persona lo aprueba.
- [ ] **T4.1 Reglas compartidas.** Totales y líneas, `splitTax()` tras el descuento, vuelto, aplicación de `roundCashTotal()` (ya existe: solo cuando todo lo que se paga en ese momento es efectivo; una seña aplicada no cuenta y un pago electrónico o fiado lo desactiva), efectivo y otros métodos esperados en el arqueo, máquinas de estado y permisos.
  - Listo cuando: cobertura completa, con tablas de casos de redondeo y pagos mixtos.
- [ ] **T4.2 Cajas y turnos.** `registers`, `register_sessions` y `cash_movements` (solo inserción, con motivo). Un turno abierto por caja y uno por cajero, con índices únicos parciales. Apertura con fondo. Movimientos `cash_in` y `cash_out`, auditados.
  - Listo cuando: dos aperturas simultáneas de la misma caja, o del mismo cajero, dejan un solo turno.
- [ ] **T4.3 Clientes básicos.** `customers`: nombre obligatorio; teléfono, RUT y correo opcionales; `credit_limit` (solo dueño o administrador). Búsqueda que muestra el teléfono para distinguir homónimos. Son datos personales: no van a logs ni a la auditoría. La exportación y el borrado completos van en T7.4, pero el modelo debe permitir anonimizar.
  - Listo cuando: se prueban permisos, `INVALID_RUT`, `INVALID_PHONE` y que la auditoría no guarde datos personales.
- [ ] **T4.4 Ventas y pagos.** `sales`, `sale_lines`, `sale_payments`. El cliente envía solo ítems, cantidades o código, y pagos: **el servidor calcula todo**. Las líneas copian nombre, precio, impuesto y costo. Idempotente por `clientSaleId`. Suma de pagos igual al total (400 `PAYMENT_MISMATCH`); vuelto calculado; en tarjeta solo método y código de autorización, **nunca el número**. Exige turno propio abierto (409 `REGISTER_NOT_OPEN`). Venta, pagos, stock (`sale`) y totales del turno, en una transacción. Respeta `blockSaleWithoutStock`. Eventos `sale.created` y `register.updated`. Módulo `pos`; funciona también sin el módulo `inventory` (definir en T4.0 si entonces se mueve stock). El pago `deposit` y el cobro de citas llegan en la fase 6.
  - Listo cuando: pasan las carreras de última unidad, venta contra cierre de turno y reintento con el mismo `clientSaleId`.
- [ ] **T4.5 Descuentos.** `discountAmount` por línea, único dato de precio que acepta el servidor (400 `INVALID_DISCOUNT`). Todo descuento requiere `pos.discount.authorize` (403 `DISCOUNT_NOT_AUTHORIZED`); en equipo compartido, con el PIN del autorizador y las reglas de bloqueo de T1.10, verificado en el servidor. La venta guarda quién autorizó y lo audita.
  - Listo cuando: ninguna venta con descuento puede guardarse sin autorizador, y el navegador no puede indicar quién fue.
- [ ] **T4.6 Fiado.** `customer_account_movements` (solo inserción). **El saldo no se guarda.** Sin límite: 409 `CREDIT_NOT_ENABLED`. `on_account` exige cliente y crea el cargo en la transacción de la venta, con el cliente bloqueado (409 `CREDIT_LIMIT_EXCEEDED`). Abonos a la cuenta: requieren turno abierto, no superan el saldo (400 `PAYMENT_EXCEEDS_BALANCE`), idempotentes; en efectivo crean un `cash_in` enlazado. La deuda es del negocio, no del local.
  - Listo cuando: dos cajas no superan juntas el límite y dos abonos simultáneos no dejan saldo negativo.
- [ ] **T4.7 Anulaciones y devoluciones.** Anular solo en el mismo turno: revierte stock (`sale_void`) y el cargo fiado con un movimiento nuevo; si dejaría saldo negativo, 409 `ACCOUNT_ALREADY_PAID` y se trata como devolución. Una venta de un turno anterior se devuelve (`sale_returns`) en el turno **actual**; cada línea indica `restocked`; reembolso independiente del pago, incluido `account_adjustment` limitado al saldo. Motivo obligatorio, autorización y auditoría. El diseño debe dejar listo que anular devuelva una seña aplicada a `held` (fase 6).
  - Listo cuando: no se devuelve dos veces la misma unidad, ni con solicitudes simultáneas, y un turno cerrado no cambia.
- [ ] **T4.8 Arqueo.** Montos contados por método; el sistema calcula lo esperado según la fórmula de `CLAUDE.md` y guarda la diferencia, con motivo obligatorio. `on_account` y `deposit` se informan aparte, igual que el redondeo y los descuentos. El turno cerrado es inmutable. Cierre por turno y por día.
  - Listo cuando: una prueba con todos los tipos de movimiento cuadra el esperado y cada ingreso cuenta una sola vez.
- [ ] **T4.9 Documentos.** Comprobante interno de 58 y 80 mm (`lib/print.ts`) con «Comprobante interno, no válido como boleta». Cola `pdf` y procesador (`pdfkit` o `@react-pdf/renderer`, sin navegador), con copia inmutable en el trabajo, bucket privado y enlaces firmados. Es el primer uso del bucket privado.
  - Listo cuando: nadie de otro negocio obtiene un enlace, repetir el trabajo es seguro y el contenido no aparece en los logs.
- [ ] **T4.10 Pantallas.** `/caja`: apertura, venta pensada para teclado y lector (el foco vuelve al buscador; atajos), táctil a 1024×768 y en teléfono, pagos, descuentos con PIN, **cambio de cajero** (la api existe desde T1.10), abonos, devoluciones y arqueo. `clientSaleId` generado en el navegador y reutilizado al reintentar. Fiado en la ficha del cliente.
  - Listo cuando: `/caja` no usa `lib/demo` (`/inicio` ya está conectado) y la venta se completa solo con teclado.
- [ ] **T4.11 Demostración y lista de compras.** Ampliar `dev:seed`, que ya crea ventas, compras, stock y fiado, con turnos, pagos y movimientos: almacén (inventario y caja) y salón de uñas (se completa con la agenda en T6.10); nunca corre en producción. La lista de compras de T3.4 pasa a usar la venta diaria promedio.
  - Listo cuando: ejecutarlo dos veces no duplica datos.
- [ ] **T4.12 Cierre.** Playwright de punta a punta (abrir, vender, fiar, abonar, devolver, cerrar), humo, revisión de código y **auditoría de seguridad con foco en dinero, idempotencia y permisos**.
  - Listo cuando: todo en verde y sin hallazgos graves abiertos.

## Fuera de esta fase

Cobro de citas y señas (fase 6), historial de compras del cliente y su exportación o borrado (fase 7), reportes y CSV (fase 7), membresías (fase 8), boleta electrónica, caja sin conexión y promociones (sin fecha).
