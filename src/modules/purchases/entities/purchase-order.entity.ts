import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { Supplier } from './supplier.entity';

/**
 * `PENDING` / `PARTIALLY_RECEIVED` / `RECEIVED` es un estado sincronizado
 * por el servicio (no puramente virtual): se recalcula comparando
 * `SUM(purchase_receipt_details.quantity_received)` contra
 * `purchase_order_details.quantity` por línea, dentro de la misma
 * transacción que inserta cada `purchase_receipt` (regla de negocio 11).
 * `CLOSED` y `CANCELLED` son las únicas transiciones manuales: `CLOSED`
 * da por terminada una orden parcial que no va a completarse;
 * `CANCELLED` solo aplica antes de cualquier recepción.
 */
export enum PurchaseOrderStatus {
  PENDING = 'PENDING',
  PARTIALLY_RECEIVED = 'PARTIALLY_RECEIVED',
  RECEIVED = 'RECEIVED',
  CLOSED = 'CLOSED',
  CANCELLED = 'CANCELLED',
}

/**
 * Orden de compra. Inmutable una vez creada — no se edita, se cancela o
 * se recibe (a través de `purchase_receipts`, que generan los movimientos
 * `IN` en `inventory_kardex` con el costo real de la recepción, no el
 * cotizado acá).
 */
@Entity('purchase_orders')
export class PurchaseOrder {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'supplier_id' })
  supplierId: string;

  @ManyToOne(() => Supplier, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'supplier_id' })
  supplier: Supplier;

  @Column({ type: 'uuid', name: 'user_id' })
  userId: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'user_id' })
  user: User;

  @Column({
    type: 'enum',
    enum: PurchaseOrderStatus,
    enumName: 'purchase_order_status',
  })
  status: PurchaseOrderStatus;

  @Column({ type: 'decimal', precision: 12, scale: 2, name: 'total_amount' })
  totalAmount: string;

  @CreateDateColumn({ type: 'timestamp', name: 'created_at' })
  createdAt: Date;
}
