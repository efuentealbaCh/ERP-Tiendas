import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Product } from '../../products/entities/product.entity';

export enum InventoryTransactionType {
  IN = 'IN',
  OUT = 'OUT',
  ADJ = 'ADJ',
}

/**
 * Indica a qué entidad apunta `referenceId`, ya que es un campo
 * polimórfico. `referenceId` siempre apunta a la fila de **detalle** de
 * origen, no al documento padre: `sale_details.id` para `'SALE'`,
 * `purchase_receipt_details.id` para `'PURCHASE'` (nunca
 * `purchase_order_details.id` — una orden puede recibirse en varios
 * eventos), `sale_return_details.id` para `'RETURN'`, `stock_adjustments.id`
 * para `'ADJUSTMENT'` — así cada movimiento es trazable a una línea de
 * producto específica.
 */
export enum InventoryReferenceType {
  SALE = 'SALE',
  PURCHASE = 'PURCHASE',
  RETURN = 'RETURN',
  ADJUSTMENT = 'ADJUSTMENT',
  ADMIN = 'ADMIN',
}

/**
 * Movimiento del kardex de inventario.
 *
 * Tabla estrictamente INMUTABLE: solo se permite INSERT. Nunca se debe
 * hacer UPDATE ni DELETE sobre estos registros — el stock disponible se
 * calcula agregando el historial completo, nunca sobrescribiendo un valor.
 * Por eso esta entidad no declara `@UpdateDateColumn` ni expone métodos
 * de actualización/borrado desde su repositorio (ver `InventoryKardexService`).
 *
 * La venta por alias rápido (`sale_mode = QUICK_ACCESS`) genera el mismo
 * tipo de movimiento `OUT` que una venta escaneada: el kardex no distingue
 * el método de captura en el POS.
 */
@Entity('inventory_kardex')
export class InventoryKardex {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'product_id' })
  productId: string;

  @ManyToOne(() => Product, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'product_id' })
  product: Product;

  @Column({
    type: 'enum',
    enum: InventoryTransactionType,
    enumName: 'inventory_transaction_type',
    name: 'transaction_type',
  })
  transactionType: InventoryTransactionType;

  @Column({
    type: 'enum',
    enum: InventoryReferenceType,
    enumName: 'inventory_reference_type',
    name: 'reference_type',
  })
  referenceType: InventoryReferenceType;

  /** Decimal para soportar productos fraccionados (KG/LITER). */
  @Column({ type: 'decimal', precision: 12, scale: 3 })
  quantity: string;

  @Column({ type: 'decimal', precision: 12, scale: 2, name: 'unit_cost' })
  unitCost: string;

  /**
   * Referencia polimórfica (VARCHAR/UUID) a la fila de **detalle** de
   * origen (ver `InventoryReferenceType`). No se modela como FK real
   * porque puede apuntar a distintas tablas según `referenceType`.
   */
  @Column({ type: 'varchar', name: 'reference_id', nullable: true })
  referenceId: string | null;

  @CreateDateColumn({ type: 'timestamp', name: 'created_at' })
  createdAt: Date;
}
