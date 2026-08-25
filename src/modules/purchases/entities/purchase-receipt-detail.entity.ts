import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Product } from '../../products/entities/product.entity';
import { PurchaseOrderDetail } from './purchase-order-detail.entity';
import { PurchaseReceipt } from './purchase-receipt.entity';

/**
 * Línea recibida de una `PurchaseReceipt`. `purchaseOrderDetailId` es
 * nullable (recepción sin orden previa); en ese caso `productId` es
 * obligatorio porque no hay línea pedida de la cual derivarlo (regla de
 * negocio 15). No hay restricción dura contra recibir más de lo pedido,
 * solo alerta a nivel de servicio.
 */
@Entity('purchase_receipt_details')
export class PurchaseReceiptDetail {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'purchase_receipt_id' })
  purchaseReceiptId: string;

  @ManyToOne(() => PurchaseReceipt, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'purchase_receipt_id' })
  purchaseReceipt: PurchaseReceipt;

  @Column({ type: 'uuid', name: 'purchase_order_detail_id', nullable: true })
  purchaseOrderDetailId: string | null;

  @ManyToOne(() => PurchaseOrderDetail, {
    onDelete: 'RESTRICT',
    nullable: true,
  })
  @JoinColumn({ name: 'purchase_order_detail_id' })
  purchaseOrderDetail: PurchaseOrderDetail | null;

  /** Requerido siempre: única forma de saber qué producto se recibió cuando no hay orden previa. */
  @Column({ type: 'uuid', name: 'product_id' })
  productId: string;

  @ManyToOne(() => Product, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'product_id' })
  product: Product;

  /** Decimal para soportar productos fraccionados (KG/LITER). */
  @Column({
    type: 'decimal',
    precision: 12,
    scale: 3,
    name: 'quantity_received',
  })
  quantityReceived: string;

  /** Costo real de esta recepción; alimenta el kardex y el costo promedio, no el cotizado. */
  @Column({ type: 'decimal', precision: 12, scale: 2, name: 'unit_cost' })
  unitCost: string;

  /** Vencimiento de este lote específico; dos recepciones del mismo producto pueden vencer en fechas distintas. */
  @Column({ type: 'date', name: 'expiration_date', nullable: true })
  expirationDate: string | null;
}
