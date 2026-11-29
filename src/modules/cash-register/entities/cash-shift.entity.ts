import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { CashRegister } from './cash-register.entity';

export enum CashShiftStatus {
  OPEN = 'OPEN',
  CLOSED = 'CLOSED',
}

/**
 * Turno de apertura/cierre de una caja física puntual (`cash_register_id`).
 * Restricción: a lo sumo un turno `OPEN` por `cash_register_id` a la vez
 * (índice único parcial `WHERE status = 'OPEN'`, ver migración) — pueden
 * coexistir turnos abiertos en cajas distintas.
 */
@Entity('cash_shifts')
export class CashShift {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'cash_register_id' })
  cashRegisterId: string;

  @ManyToOne(() => CashRegister, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'cash_register_id' })
  cashRegister: CashRegister;

  @Column({ type: 'uuid', name: 'user_id' })
  userId: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'user_id' })
  user: User;

  @Column({ type: 'decimal', precision: 12, scale: 2, name: 'opening_amount' })
  openingAmount: string;

  @Column({
    type: 'decimal',
    precision: 12,
    scale: 2,
    name: 'closing_amount',
    nullable: true,
  })
  closingAmount: string | null;

  /**
   * Solo efectivo: apertura + ventas CASH − devoluciones CASH + movimientos
   * manuales de caja de este turno (fórmula completa en regla de negocio 12).
   */
  @Column({
    type: 'decimal',
    precision: 12,
    scale: 2,
    name: 'expected_amount',
    nullable: true,
  })
  expectedAmount: string | null;

  /** Obligatorio a nivel de servicio si `closingAmount !== expectedAmount` al cerrar el turno. */
  @Column({ type: 'text', name: 'discrepancy_reason', nullable: true })
  discrepancyReason: string | null;

  @Column({
    type: 'enum',
    enum: CashShiftStatus,
    enumName: 'cash_shift_status',
  })
  status: CashShiftStatus;

  @CreateDateColumn({ type: 'timestamp', name: 'opened_at' })
  openedAt: Date;

  @Column({ type: 'timestamp', name: 'closed_at', nullable: true })
  closedAt: Date | null;
}
