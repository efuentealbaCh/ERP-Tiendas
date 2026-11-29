import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { SaleDetail } from '../../sales/entities/sale-detail.entity';
import { SaleReturn } from './sale-return.entity';

/**
 * Línea devuelta de una `SaleReturn`, referenciando la `sale_detail`
 * original. El restock es una decisión manual por línea: solo si
 * `restocked = true` se genera un movimiento `IN` en `inventory_kardex`
 * (`reference_type = 'RETURN'`, `reference_id = sale_return_details.id`);
 * si es `false` (ej. producto dañado/abierto), la devolución queda
 * registrada pero el stock vendible no aumenta (regla de negocio 10).
 */
@Entity('sale_return_details')
export class SaleReturnDetail {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'sale_return_id' })
  saleReturnId: string;

  @ManyToOne(() => SaleReturn, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'sale_return_id' })
  saleReturn: SaleReturn;

  @Column({ type: 'uuid', name: 'sale_detail_id' })
  saleDetailId: string;

  @ManyToOne(() => SaleDetail, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'sale_detail_id' })
  saleDetail: SaleDetail;

  /** Decimal para soportar productos fraccionados (KG/LITER). */
  @Column({
    type: 'decimal',
    precision: 12,
    scale: 3,
    name: 'quantity_returned',
  })
  quantityReturned: string;

  @Column({ type: 'boolean' })
  restocked: boolean;

  @Column({ type: 'decimal', precision: 12, scale: 2, name: 'refund_amount' })
  refundAmount: string;
}
