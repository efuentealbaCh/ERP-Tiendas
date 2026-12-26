# Fase 5: compras y traslados

**Estado: pendiente.**

**Resultado:** el negocio registra a sus proveedores y recepciones, conoce el costo promedio de cada producto y traslada stock entre locales.

**Depende de:** la fase 3 y, para el costo copiado en las ventas, la fase 4. Reglas: «Purchasing» e «Inventory» en [CLAUDE.md](../../CLAUDE.md). Criterios comunes: [README.md](README.md).

**Ya existe:** una versión mínima y de solo lectura de `suppliers`, `stock_receipts` y `stock_receipt_lines` para el inicio (ver «Modelo de datos» en [PRODUCT.md](../PRODUCT.md)). Esta fase la completa con una migración nueva, sin volver a crearla.

## Decisiones pendientes (se cierran en T5.0)

| Tema | Pregunta |
| ---- | -------- |
| Costo promedio | El costo es del producto y el stock es por local: ¿sobre qué cantidad se pondera? ¿Qué pasa con stock cero o negativo? |
| Precisión | El costo es neto y entero en CLP. Para productos por peso o volumen, ¿en qué unidad se guarda para no perder precisión? |
| Documento repetido | ¿Se impide registrar dos veces la misma factura o guía de un proveedor? |
| Pago en efectivo | Pagar a un proveedor desde la caja es un `cash_out`: ¿se enlaza con la recepción? |
| Traslados | ¿Se puede anular un envío antes de recibirlo? ¿Quién puede enviar y recibir? |

## Tareas

| Tarea | Depende de | Persona |
| ----- | ---------- | ------- |
| T5.0 Diseño de la fase | Fase 4 |  |
| T5.1 Costo promedio | T5.0 |  |
| T5.2 Proveedores | T5.0 |  |
| T5.3 Recepciones | T5.1, T5.2 |  |
| T5.4 Traslados | T5.0 |  |
| T5.5 Pantallas | T5.3, T5.4 |  |
| T5.6 Cierre de la fase | T5.5 |  |

## Orden y trabajo en paralelo

| Ola | En paralelo |
| --- | ----------- |
| 1 | T5.0 |
| 2 | T5.1, T5.2 y T5.4 |
| 3 | T5.3 |
| 4 | T5.5 |
| 5 | T5.6 |

## Detalle

- [ ] **T5.0 Diseño.** `docs/design/phase-5.md`.
  - Listo cuando: una persona lo aprueba.
- [ ] **T5.1 Costo promedio.** `weightedAverageCost()` en `@app/utils`.
  - Listo cuando: cobertura completa, con stock cero, negativo y redondeo según lo decidido.
- [ ] **T5.2 Proveedores.** `suppliers`: nombre único por negocio y RUT opcional, validado si viene.
  - Listo cuando: se prueban duplicados e `INVALID_RUT`.
- [ ] **T5.3 Recepciones.** `stock_receipts` y sus líneas: proveedor, local, factura o guía, cantidad, costo neto y **`expires_on` por línea** (nunca en el producto). Confirmar suma stock (`purchase`) y actualiza el costo promedio en una transacción. Una recepción confirmada es inmutable: se corrige con ajustes.
  - Listo cuando: confirmar dos veces no duplica stock y dos recepciones simultáneas del mismo producto dejan el costo correcto.
- [ ] **T5.4 Traslados.** En dos pasos: enviado (sale del origen, `transfer_out`) y recibido (entra al destino, `transfer_in`); las diferencias son un `adjustment` con motivo. Solo entre locales del mismo negocio, auditado.
  - Listo cuando: no se recibe dos veces, ni a la vez, y el stock total más lo que está en tránsito cuadra.
- [ ] **T5.5 Pantallas.** Proveedores, recepciones y traslados.
  - Listo cuando: el flujo completo se hace desde la web.
- [ ] **T5.6 Cierre.** Playwright, humo, revisión y auditoría.
  - Listo cuando: todo en verde y sin hallazgos graves abiertos.

## Fuera de esta fase

Órdenes de compra a proveedores, alertas de vencimiento, stock por lote y consumo por vencimiento (sin fecha). **La fecha de vencimiento sí se guarda desde esta fase.**
