import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { PaymentMethod } from '../../../common/enums/payment-method.enum';
import { CashMovement } from '../../cash-register/entities/cash-movement.entity';
import { SaleReturn } from '../../sale-returns/entities/sale-return.entity';
import { Sale } from '../../sales/entities/sale.entity';
import { User } from '../../users/entities/user.entity';
import { Client } from './client.entity';

export enum ClientCreditMovementType {
  CHARGE = 'CHARGE',
  PAYMENT = 'PAYMENT',
}

/**
 * Ledger de fiado/crédito a clientes (regla de negocio 14). El saldo
 * adeudado se calcula dinámicamente como `Σ(CHARGE) − Σ(PAYMENT)`, nunca
 * una columna de saldo que se sobreescribe — mismo principio que el
 * kardex.
 *
 * Tabla estrictamente INMUTABLE: solo INSERT, nunca UPDATE ni DELETE.
 */
@Entity('client_credit_movements')
export class ClientCreditMovement {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'client_id' })
  clientId: string;

  @ManyToOne(() => Client, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'client_id' })
  client: Client;

  @Column({
    type: 'enum',
    enum: ClientCreditMovementType,
    enumName: 'client_credit_movement_type',
  })
  type: ClientCreditMovementType;

  @Column({ type: 'decimal', precision: 12, scale: 2 })
  amount: string;

  /** Solo si `type = 'CHARGE'`: la venta CREDIT que generó la deuda. */
  @Column({ type: 'uuid', name: 'sale_id', nullable: true })
  saleId: string | null;

  @ManyToOne(() => Sale, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'sale_id' })
  sale: Sale | null;

  /**
   * Solo si `type = 'PAYMENT'` y el origen es la devolución de una venta
   * a fiado (no un pago real del cliente).
   */
  @Column({ type: 'uuid', name: 'sale_return_id', nullable: true })
  saleReturnId: string | null;

  @ManyToOne(() => SaleReturn, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'sale_return_id' })
  saleReturn: SaleReturn | null;

  /**
   * Solo si `type = 'PAYMENT'` con origen en un pago real del cliente;
   * `NULL` si el origen es `saleReturnId`.
   */
  @Column({
    type: 'enum',
    enum: PaymentMethod,
    enumName: 'payment_method',
    name: 'payment_method',
    nullable: true,
  })
  paymentMethod: PaymentMethod | null;

  /**
   * Si el abono fue en efectivo recibido en caja, enlaza al movimiento de
   * caja correspondiente para que el arqueo lo capture sin duplicar el
   * registro.
   */
  @Column({ type: 'uuid', name: 'cash_movement_id', nullable: true })
  cashMovementId: string | null;

  @ManyToOne(() => CashMovement, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'cash_movement_id' })
  cashMovement: CashMovement | null;

  @Column({ type: 'uuid', name: 'user_id' })
  userId: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'user_id' })
  user: User;

  @CreateDateColumn({ type: 'timestamp', name: 'created_at' })
  createdAt: Date;
}
