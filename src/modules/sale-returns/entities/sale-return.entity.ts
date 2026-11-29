import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { CashShift } from '../../cash-register/entities/cash-shift.entity';
import { Sale } from '../../sales/entities/sale.entity';
import { User } from '../../users/entities/user.entity';

/**
 * Puede diferir del `payment_method` de la venta original.
 * `'CREDIT_ADJUSTMENT'` es para devolver un producto de una venta
 * `CREDIT` — no mueve plata, genera un `ClientCreditMovement` tipo
 * `PAYMENT` que reduce la deuda del cliente (ver regla de negocio 10).
 */
export enum RefundMethod {
  CASH = 'CASH',
  CARD = 'CARD',
  TRANSFER = 'TRANSFER',
  CREDIT_ADJUSTMENT = 'CREDIT_ADJUSTMENT',
  OTHER = 'OTHER',
}

/**
 * Cancelación/devolución (total o parcial) de una venta `COMPLETED`.
 * No existe un mecanismo separado de "anular venta completa": una
 * anulación total es un `SaleReturn` cuyas `SaleReturnDetail` cubren el
 * 100% de las líneas y cantidades de la venta original (regla 10).
 *
 * Tabla INMUTABLE, igual que `sales`: solo INSERT.
 *
 * `cashShiftId` es el turno **actual** donde se procesa la devolución, no
 * el de la venta original — una devolución puede procesarse incluso con
 * el turno original ya cerrado.
 */
@Entity('sale_returns')
export class SaleReturn {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'sale_id' })
  saleId: string;

  @ManyToOne(() => Sale, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'sale_id' })
  sale: Sale;

  @Column({ type: 'uuid', name: 'cash_shift_id' })
  cashShiftId: string;

  @ManyToOne(() => CashShift, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'cash_shift_id' })
  cashShift: CashShift;

  @Column({ type: 'uuid', name: 'user_id' })
  userId: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'user_id' })
  user: User;

  @Column({ type: 'text', nullable: true })
  reason: string | null;

  @Column({
    type: 'enum',
    enum: RefundMethod,
    enumName: 'refund_method',
    name: 'refund_method',
  })
  refundMethod: RefundMethod;

  /**
   * Debe validarse a nivel de servicio (no de constraint) contra la suma
   * de `sale_return_details.refund_amount` de esta devolución.
   */
  @Column({
    type: 'decimal',
    precision: 12,
    scale: 2,
    name: 'total_refund_amount',
  })
  totalRefundAmount: string;

  @CreateDateColumn({ type: 'timestamp', name: 'created_at' })
  createdAt: Date;
}
