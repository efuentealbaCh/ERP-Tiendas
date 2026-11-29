import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Category } from '../../categories/entities/category.entity';

/** Unidad de medida sobre la que aplican `price` y `quantity` en ventas/kardex. */
export enum ProductUnitType {
  UNIT = 'UNIT',
  KG = 'KG',
  LITER = 'LITER',
}

/**
 * Determina si el POS espera un escaneo de código de barras (`BARCODE`)
 * o si el producto se vende por acceso rápido con alias (`QUICK_ACCESS`),
 * ingresando cantidad/monto en la unidad del producto.
 */
export enum ProductSaleMode {
  BARCODE = 'BARCODE',
  QUICK_ACCESS = 'QUICK_ACCESS',
}

@Entity('products')
export class Product {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** No todo producto se escanea: nullable a propósito. */
  @Column({ type: 'varchar', unique: true, nullable: true })
  sku: string | null;

  @Column({ type: 'varchar', nullable: true })
  barcode: string | null;

  @Column({ type: 'varchar' })
  name: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ type: 'uuid', name: 'category_id' })
  categoryId: string;

  @ManyToOne(() => Category, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'category_id' })
  category: Category;

  /** Precio expresado por unidad de `unitType` (por unidad, por KG o por litro). */
  @Column({ type: 'decimal', precision: 12, scale: 2 })
  price: string;

  @Column({
    type: 'enum',
    enum: ProductUnitType,
    enumName: 'product_unit_type',
    name: 'unit_type',
  })
  unitType: ProductUnitType;

  @Column({
    type: 'enum',
    enum: ProductSaleMode,
    enumName: 'product_sale_mode',
    name: 'sale_mode',
  })
  saleMode: ProductSaleMode;

  /** Pseudónimo/botón visible en el POS cuando `saleMode = QUICK_ACCESS`. */
  @Column({ type: 'varchar', name: 'quick_access_alias', nullable: true })
  quickAccessAlias: string | null;

  /** Umbral para alertas de stock bajo. Nullable: no todos los productos lo requieren. */
  @Column({
    type: 'decimal',
    precision: 12,
    scale: 3,
    name: 'min_stock_threshold',
    nullable: true,
  })
  minStockThreshold: string | null;

  @Column({ type: 'boolean', name: 'expiration_tracked', default: false })
  expirationTracked: boolean;

  /**
   * Costo promedio ponderado vigente. A diferencia del stock (100%
   * dinámico agregando el kardex), esta es una columna cacheada que se
   * actualiza dentro de la misma transacción que cada movimiento `IN`,
   * porque el promedio ponderado es una operación secuencial/con estado
   * (regla de negocio 11): `nuevo_promedio = (promedio_actual * stock_actual
   * + cantidad_recibida * costo_real) / (stock_actual + cantidad_recibida)`.
   * Los movimientos `OUT` leen este valor vigente como su `unit_cost` en
   * el kardex, no lo recalculan.
   */
  @Column({
    type: 'decimal',
    precision: 12,
    scale: 2,
    name: 'average_cost',
    default: 0,
  })
  averageCost: string;

  @Column({ type: 'boolean', name: 'is_active', default: true })
  isActive: boolean;
}
