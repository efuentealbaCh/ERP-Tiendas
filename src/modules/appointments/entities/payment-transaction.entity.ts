import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export enum PaymentGateway {
  TRANSBANK_WEBPAY = 'TRANSBANK_WEBPAY',
  MERCADO_PAGO = 'MERCADO_PAGO',
}

/**
 * Hoy solo se usa para señas de reserva online (`APPOINTMENT_DEPOSIT`);
 * `'SALE'` queda listo para un futuro checkout online, sin diseño
 * adicional todavía.
 */
export enum PaymentTransactionReferenceType {
  APPOINTMENT_DEPOSIT = 'APPOINTMENT_DEPOSIT',
  SALE = 'SALE',
}

export enum PaymentTransactionStatus {
  INITIATED = 'INITIATED',
  AUTHORIZED = 'AUTHORIZED',
  FAILED = 'FAILED',
  REVERSED = 'REVERSED',
  REFUNDED = 'REFUNDED',
}

/**
 * Transacción de pago online (Transbank Webpay / Mercado Pago). Flujo de
 * dos pasos (regla de negocio 19): se crea en `INITIATED` con el
 * `external_token` del gateway, y se confirma/"commitea" luego, quedando
 * `AUTHORIZED` o `FAILED`.
 *
 * Igual que `appointment_deposits` y `cash_shifts`, es una entidad de una
 * sola instancia con pocas transiciones de estado — no aplica el patrón
 * ledger insert-only.
 */
@Entity('payment_transactions')
export class PaymentTransaction {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({
    type: 'enum',
    enum: PaymentGateway,
    enumName: 'payment_gateway',
  })
  gateway: PaymentGateway;

  @Column({
    type: 'enum',
    enum: PaymentTransactionReferenceType,
    enumName: 'payment_transaction_reference_type',
    name: 'reference_type',
  })
  referenceType: PaymentTransactionReferenceType;

  /**
   * Referencia polimórfica (VARCHAR/UUID): `appointment_deposits.id` o
   * `sales.id` según `referenceType`. No se modela como FK real por la
   * misma razón que `inventory_kardex.reference_id`.
   */
  @Column({ type: 'varchar', name: 'reference_id' })
  referenceId: string;

  /** Identificador propio que se le pasa al gateway. */
  @Column({ type: 'varchar', name: 'buy_order', unique: true })
  buyOrder: string;

  @Column({ type: 'varchar', name: 'session_id', nullable: true })
  sessionId: string | null;

  /** Token que entrega el gateway al iniciar; se usa para confirmar el resultado. */
  @Column({ type: 'varchar', name: 'external_token', nullable: true })
  externalToken: string | null;

  @Column({ type: 'decimal', precision: 12, scale: 2 })
  amount: string;

  @Column({
    type: 'enum',
    enum: PaymentTransactionStatus,
    enumName: 'payment_transaction_status',
  })
  status: PaymentTransactionStatus;

  @Column({ type: 'varchar', name: 'authorization_code', nullable: true })
  authorizationCode: string | null;

  @Column({ type: 'varchar', name: 'card_last_digits', nullable: true })
  cardLastDigits: string | null;

  /**
   * Respuesta cruda del gateway tal cual la entrega. Transbank y Mercado
   * Pago no comparten estructura de campos — normalizar cada uno en
   * columnas propias no vale la pena todavía con un solo caso de uso.
   */
  @Column({ type: 'jsonb', name: 'raw_response', nullable: true })
  rawResponse: Record<string, unknown> | null;

  @CreateDateColumn({ type: 'timestamp', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamp', name: 'updated_at' })
  updatedAt: Date;
}
