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

  /** Decimal para soportar productos fraccionados (KG/LITER). */
  @Column({ type: 'decimal', precision: 12, scale: 3 })
  quantity: string;

  @Column({ type: 'decimal', precision: 12, scale: 2, name: 'unit_cost' })
  unitCost: string;

  /**
   * Referencia polimórfica (VARCHAR/UUID) al origen del movimiento
   * (ej. `sale_id`, `purchase_order_id`). No se modela como FK real
   * porque puede apuntar a distintas tablas según `transaction_type`.
   */
  @Column({ type: 'varchar', name: 'reference_id', nullable: true })
  referenceId: string | null;

  @CreateDateColumn({ type: 'timestamp', name: 'created_at' })
  createdAt: Date;
}
