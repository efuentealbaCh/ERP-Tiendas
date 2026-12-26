# Fase 3: inventario

**Estado: pendiente.**

**Resultado:** cada local conoce su stock, todo cambio queda como movimiento con autor, y el equipo recibe avisos de stock bajo.

**Depende de:** la fase 2. Reglas: «Inventory» y «Real-time — Socket.IO» en [CLAUDE.md](../../CLAUDE.md). Criterios comunes: [README.md](README.md).

**Ya existe:** una versión mínima y de solo lectura de `stock_levels` para el inicio (ver «Modelo de datos» en [PRODUCT.md](../PRODUCT.md)). Esta fase la completa con una migración nueva, sin volver a crearla.

## Decisiones pendientes (se cierran en T3.0)

| Tema | Pregunta |
| ---- | -------- |
| Stock objetivo | La lista de compras usa «target stock», que no está en el modelo de datos. ¿Es un campo del producto o por local? |
| Mínimo | `minStock` está en el producto. ¿Hace falta uno por local? |
| Venta diaria promedio | ¿Cuántos días se usan (N)? Las ventas llegan en la fase 4 |
| Avisos push | ¿Se hacen en esta fase o basta el aviso en el panel? Requieren claves VAPID y permiso del navegador |
| Conteo físico | ¿Se cuenta producto por producto o con una sesión de conteo? ¿Qué pasa si se vende mientras se cuenta? |

## Tareas

| Tarea | Depende de | Persona |
| ----- | ---------- | ------- |
| T3.0 Diseño de la fase | Fase 2 |  |
| T3.1 Stock y movimientos | T3.0 |  |
| T3.2 Conteos, ajustes y mermas | T3.1 |  |
| T3.3 Tiempo real | T3.0 |  |
| T3.4 Stock bajo y lista de compras | T3.1, T3.3 |  |
| T3.5 Cola de notificaciones y push | T3.4 |  |
| T3.6 Pantallas | T3.2, T3.4 |  |
| T3.7 Cierre de la fase | T3.5, T3.6 |  |

## Orden y trabajo en paralelo

| Ola | En paralelo |
| --- | ----------- |
| 1 | T3.0 |
| 2 | T3.1 y T3.3 |
| 3 | T3.2 y T3.4 |
| 4 | T3.5 y T3.6 |
| 5 | T3.7 |

## Detalle

- [ ] **T3.0 Diseño.** `docs/design/phase-3.md`, contratos y nombres de los eventos en `@app/types`.
  - Listo cuando: una persona lo aprueba.
- [ ] **T3.1 Stock y movimientos.** `stock_levels` y `stock_movements` (solo inserción). Tipos: `purchase`, `sale`, `sale_return`, `sale_void`, `count`, `adjustment`, `waste`, `transfer_out`, `transfer_in`, `service_consumption`. Cada movimiento guarda `delta` con signo, `quantityAfter`, copia de `unitCost`, documento de origen y autor. El stock cambia **solo** con `UPDATE ... SET quantity = quantity + $delta RETURNING quantity`, en la misma transacción que el movimiento. Un servicio del módulo (no otra tabla) es lo que usarán caja, compras y agenda. El diseño debe permitir agregar `lot_id` sin reescribir la historia. Rutas con módulo `inventory`.
  - Listo cuando: dos movimientos simultáneos de la misma fila dan el total y los `quantityAfter` correctos, y `erp_app` no puede cambiar ni borrar movimientos.
- [ ] **T3.2 Conteos, ajustes y mermas.** `count` fija la cantidad y registra la diferencia; `adjustment` y `waste` exigen motivo (400 `REASON_REQUIRED`). Todo auditado. El stock puede quedar negativo; el ajuste del local `blockSaleWithoutStock` se crea aquí y lo aplica la caja (409 `OUT_OF_STOCK`).
  - Listo cuando: un conteo simultáneo con otro movimiento no pierde ninguno.
- [ ] **T3.3 Tiempo real.** Gateway Socket.IO en la api con `@socket.io/redis-adapter` y emisor `@socket.io/redis-emitter` en los workers. Autentica con la cookie, rechaza un `Origin` distinto de `APP_URL`, suscripción `store.subscribe` con las mismas reglas de acceso que REST, y `RealtimeService`; no se guardan ids de socket. Debe respetar sesión revocada, cajero activo y membresía desactivada **también en conexiones ya abiertas**. Revisar Caddy, la CSP, la red y el apagado ordenado. Eventos de esta fase: `stock.updated` y `stock.low`.
  - Listo cuando: con `socket.io-client` se prueba que nadie recibe eventos de otro negocio o local, ni después de perder el acceso.
- [ ] **T3.4 Stock bajo y lista de compras.** Aviso a dueño, administrador y bodega cuando `quantity <= minStock`, **una vez por cruce**; insignia en el panel. Lista de compras desde mínimo y objetivo; el promedio de ventas se completa en T4.11.
  - Listo cuando: bajar varias veces bajo el mínimo avisa una vez, y reponer y volver a bajar avisa de nuevo.
- [ ] **T3.5 Notificaciones.** Cola `notif` y su procesador en los workers; push con VAPID (**requiere decisión**).
  - Listo cuando: repetir el trabajo no duplica efectos y una suscripción caducada se elimina.
- [ ] **T3.6 Pantallas.** `/inventario`: stock por local, historial de movimientos, conteo, ajuste, merma, alertas y lista de compras, actualizadas en vivo.
  - Listo cuando: todo lo anterior se hace desde `/inventario` (hoy solo consulta existencias).
- [ ] **T3.7 Cierre.** Playwright, humo (incluye la conexión por `/socket.io` con Caddy), revisión y auditoría, con foco en el gateway.
  - Listo cuando: todo en verde y sin hallazgos graves abiertos.

## Fuera de esta fase

Descuento de stock por venta (fase 4), recepciones y traslados entre locales (fase 5), consumo de insumos (fase 8), alertas de vencimiento y stock por lote (sin fecha).
