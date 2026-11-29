import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { CashShift } from './cash-shift.entity';

export enum CashMovementType {
  IN = 'IN',
  OUT = 'OUT',
}

/**
 * Movimiento manual de efectivo en una caja (retiro para vueltos, pago a
 * proveedor en efectivo, retiro del dueño, etc.) — cualquier entrada/salida
 * de efectivo que no sea una venta o devolución.
 *
 * Tabla estrictamente INMUTABLE: solo INSERT, nunca UPDATE ni DELETE (ver
 * regla de negocio 12). Sin esto el arqueo de caja nunca cuadra con la
 * operación real del negocio.
 */
@Entity('cash_movements')
export class CashMovement {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'cash_shift_id' })
  cashShiftId: string;

  @ManyToOne(() => CashShift, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'cash_shift_id' })
  cashShift: CashShift;

  @Column({
    type: 'enum',
    enum: CashMovementType,
    enumName: 'cash_movement_type',
  })
  type: CashMovementType;

  @Column({ type: 'decimal', precision: 12, scale: 2 })
  amount: string;

  /** Obligatorio: es plata sin respaldo de una venta. */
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
