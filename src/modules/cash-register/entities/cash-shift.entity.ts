import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { User } from '../../users/entities/user.entity';

export enum CashShiftStatus {
  OPEN = 'OPEN',
  CLOSED = 'CLOSED',
}

@Entity('cash_shifts')
export class CashShift {
  @PrimaryGeneratedColumn('uuid')
  id: string;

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

  /** Calculado a partir de las ventas del turno. */
  @Column({
    type: 'decimal',
    precision: 12,
    scale: 2,
    name: 'expected_amount',
    nullable: true,
  })
  expectedAmount: string | null;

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
