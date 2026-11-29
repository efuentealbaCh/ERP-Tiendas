import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Service } from '../../appointments/entities/service.entity';
import { Product } from '../../products/entities/product.entity';
import { Sale } from './sale.entity';

/**
 * Línea de una venta. **Exactamente uno** de `productId`/`serviceId` debe
 * estar seteado (validado a nivel de servicio, no de constraint de BD):
 * una línea de servicio no genera movimiento de kardex, no tiene stock.
 */
@Entity('sale_details')
export class SaleDetail {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'sale_id' })
  saleId: string;

  @ManyToOne(() => Sale, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'sale_id' })
  sale: Sale;

  @Column({ type: 'uuid', name: 'product_id', nullable: true })
  productId: string | null;

  @ManyToOne(() => Product, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'product_id' })
  product: Product | null;

  @Column({ type: 'uuid', name: 'service_id', nullable: true })
  serviceId: string | null;

  @ManyToOne(() => Service, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'service_id' })
  service: Service | null;

  /** Decimal para soportar productos fraccionados (KG/LITER). */
  @Column({ type: 'decimal', precision: 12, scale: 3 })
  quantity: string;

  /** Snapshot del precio al momento de la venta; no cambia si luego cambia el precio del producto/servicio. */
  @Column({ type: 'decimal', precision: 12, scale: 2, name: 'unit_price' })
  unitPrice: string;

  /** Descuento aplicado a esta línea; requiere `sales.discount_authorized_by`. */
  @Column({
    type: 'decimal',
    precision: 12,
    scale: 2,
    name: 'discount_amount',
    default: 0,
  })
  discountAmount: string;

  /** `quantity * unit_price − discount_amount`. */
  @Column({ type: 'decimal', precision: 12, scale: 2 })
  subtotal: string;
}
