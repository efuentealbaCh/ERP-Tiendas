/**
 * Medio de pago genérico, reutilizado por los ledgers que registran pagos
 * "puente" hacia `cash_movements` (abonos de fiado, pagos a proveedor,
 * señas de citas): `client_credit_movements.payment_method`,
 * `supplier_account_movements.payment_method` y
 * `appointment_deposits.payment_method` comparten exactamente este mismo
 * conjunto de valores según el diccionario de datos del proyecto.
 *
 * No confundir con `SalePaymentMethod` (agrega `CREDIT`) ni con
 * `RefundMethod` (agrega `CREDIT_ADJUSTMENT`), que son enums propios de
 * `sales` y `sale_returns` respectivamente porque su conjunto de valores
 * difiere.
 */
export enum PaymentMethod {
  CASH = 'CASH',
  CARD = 'CARD',
  TRANSFER = 'TRANSFER',
  OTHER = 'OTHER',
}
