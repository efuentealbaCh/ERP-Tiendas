import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

/**
 * Feature flag manual de un módulo de vertical (ej. `appointments`,
 * `cash_register`, `purchases`). El negocio es single-tenant pero puede
 * combinar rubros: cada módulo se activa/desactiva acá, nunca por un
 * "tipo de negocio" fijo. Consultada por `ModuleEnabledGuard`.
 */
@Entity('business_modules')
export class BusinessModule {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', name: 'module_key', unique: true })
  moduleKey: string;

  @Column({ type: 'boolean', default: false })
  enabled: boolean;

  @Column({ type: 'jsonb', nullable: true })
  settings: Record<string, unknown> | null;
}
