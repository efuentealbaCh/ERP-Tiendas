import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { PurchaseOrder } from './purchase-order.entity';

/**
 * Evento de recepción de mercadería. Una orden puede tener varias
 * recepciones a lo largo del tiempo (entregas parciales).
 * `purchaseOrderId` es nullable para permitir recepciones directas sin
 * orden de compra previa, común en negocios chicos que compran de forma
 * informal en la mayorista (regla de negocio 15).
 *
 * Tabla estrictamente INMUTABLE: solo INSERT, nunca UPDATE ni DELETE.
 */
@Entity('purchase_receipts')
export class PurchaseReceipt {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'purchase_order_id', nullable: true })
  purchaseOrderId: string | null;

  @ManyToOne(() => PurchaseOrder, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'purchase_order_id' })
  purchaseOrder: PurchaseOrder | null;

  @Column({ type: 'uuid', name: 'user_id' })
  userId: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'user_id' })
  user: User;

  /** Folio/guía del proveedor. */
  @Column({ type: 'varchar', name: 'invoice_number', nullable: true })
  invoiceNumber: string | null;

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  @CreateDateColumn({ type: 'timestamp', name: 'received_at' })
  receivedAt: Date;
}
