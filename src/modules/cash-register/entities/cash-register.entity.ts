import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

/**
 * Identidad lógica de una caja física (ej. "Caja 1", "Caja mesón").
 * El emparejamiento con un dispositivo real (PWA, lector de código de
 * barras) es un tema de capa de aplicación/hardware a resolver más
 * adelante, no de este modelo.
 */
@Entity('cash_registers')
export class CashRegister {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar' })
  name: string;

  @Column({ type: 'boolean', name: 'is_active', default: true })
  isActive: boolean;
}
