import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Product } from '../../products/entities/product.entity';
import { User } from '../../users/entities/user.entity';

/**
 * Ajuste manual de stock (mermas, conteos físicos, etc.). Genera el
 * movimiento `ADJ` correspondiente en `inventory_kardex`
 * (`reference_type = 'ADJUSTMENT'`, `reference_id = stock_adjustments.id`).
 * Sin autorización especial de rol — cualquier usuario con acceso al
 * módulo de inventario puede registrarlo, solo queda registrado quién y
 * por qué.
 *
 * Tabla estrictamente INMUTABLE: solo INSERT, nunca UPDATE ni DELETE.
 */
@Entity('stock_adjustments')
export class StockAdjustment {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'product_id' })
  productId: string;

  @ManyToOne(() => Product, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'product_id' })
  product: Product;

  /** Con signo: positivo suma stock, negativo resta. Decimal para KG/LITER. */
  @Column({ type: 'decimal', precision: 12, scale: 3, name: 'quantity_delta' })
  quantityDelta: string;

  @Column({ type: 'text' })
  reason: string;

  @Column({ type: 'uuid', name: 'user_id' })
  userId: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'user_id' })
  user: User;

  @CreateDateColumn({ type: 'timestamp', name: 'created_at' })
  createdAt: Date;
}
