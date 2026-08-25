import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

/**
 * Servicio ofrecido por el negocio (ej. corte, tatuaje). Módulo
 * `appointments` (vertical, feature flag).
 */
@Entity('services')
export class Service {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar' })
  name: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ type: 'int', name: 'default_duration_minutes' })
  defaultDurationMinutes: number;

  /** `NULL` para servicios de cotización a medida (ej. tatuaje por pieza). */
  @Column({
    type: 'decimal',
    precision: 12,
    scale: 2,
    name: 'default_price',
    nullable: true,
  })
  defaultPrice: string | null;

  @Column({ type: 'boolean', name: 'requires_deposit', default: false })
  requiresDeposit: boolean;

  @Column({ type: 'boolean', name: 'is_active', default: true })
  isActive: boolean;
}
