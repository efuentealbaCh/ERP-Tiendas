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
import { User } from '../../users/entities/user.entity';
import { PurchaseReceipt } from './purchase-receipt.entity';
import { Supplier } from './supplier.entity';

export enum SupplierAccountMovementType {
  CHARGE = 'CHARGE',
  PAYMENT = 'PAYMENT',
}

/**
 * Cuentas por pagar a proveedores. Espejo de `ClientCreditMovement` en
 * sentido inverso: lo que el negocio le debe a cada proveedor, calculado
 * dinámicamente como `Σ(CHARGE) − Σ(PAYMENT)` (regla de negocio 15). Un
 * `CHARGE` se genera automáticamente al crear un `PurchaseReceipt`, por
 * el monto real recibido (no el cotizado).
 *
 * Tabla estrictamente INMUTABLE: solo INSERT, nunca UPDATE ni DELETE.
 */
@Entity('supplier_account_movements')
export class SupplierAccountMovement {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'supplier_id' })
  supplierId: string;

  @ManyToOne(() => Supplier, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'supplier_id' })
  supplier: Supplier;

  @Column({
    type: 'enum',
    enum: SupplierAccountMovementType,
    enumName: 'supplier_account_movement_type',
  })
  type: SupplierAccountMovementType;

  @Column({ type: 'decimal', precision: 12, scale: 2 })
  amount: string;

  /** Solo si `type = 'CHARGE'`: la recepción que generó la deuda. */
  @Column({ type: 'uuid', name: 'purchase_receipt_id', nullable: true })
  purchaseReceiptId: string | null;

  @ManyToOne(() => PurchaseReceipt, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'purchase_receipt_id' })
  purchaseReceipt: PurchaseReceipt | null;

  /** Solo si `type = 'PAYMENT'`. */
  @Column({
    type: 'enum',
    enum: PaymentMethod,
    enumName: 'payment_method',
    name: 'payment_method',
    nullable: true,
  })
  paymentMethod: PaymentMethod | null;

  /** Si se pagó en efectivo desde la caja. */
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
