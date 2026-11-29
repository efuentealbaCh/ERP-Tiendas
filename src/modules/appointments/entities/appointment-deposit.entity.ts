import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { PaymentMethod } from '../../../common/enums/payment-method.enum';
import { CashMovement } from '../../cash-register/entities/cash-movement.entity';
import { User } from '../../users/entities/user.entity';
import { AppointmentProject } from './appointment-project.entity';
import { Appointment } from './appointment.entity';
import { PaymentTransaction } from './payment-transaction.entity';

export enum AppointmentDepositStatus {
  HELD = 'HELD',
  APPLIED = 'APPLIED',
  FORFEITED = 'FORFEITED',
  REFUNDED = 'REFUNDED',
}

/**
 * Seña de una cita o proyecto (al menos uno de `appointmentId`/`projectId`
 * debe estar seteado, validado a nivel de servicio). Independiente de
 * `sales` — no genera una venta al momento de pagarse (regla de negocio 17).
 *
 * A diferencia de los ledgers insert-only (kardex, cash_movements,
 * client_credit_movements), acá **sí** hay una columna `status` mutable:
 * es una entidad de una sola instancia con un ciclo de vida de pocas
 * transiciones (como `cash_shifts.status`), no un historial de muchas
 * filas que se agregan.
 */
@Entity('appointment_deposits')
export class AppointmentDeposit {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'appointment_id', nullable: true })
  appointmentId: string | null;

  @ManyToOne(() => Appointment, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'appointment_id' })
  appointment: Appointment | null;

  @Column({ type: 'uuid', name: 'project_id', nullable: true })
  projectId: string | null;

  @ManyToOne(() => AppointmentProject, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'project_id' })
  project: AppointmentProject | null;

  @Column({ type: 'decimal', precision: 12, scale: 2 })
  amount: string;

  @Column({
    type: 'enum',
    enum: PaymentMethod,
    enumName: 'payment_method',
    name: 'payment_method',
  })
  paymentMethod: PaymentMethod;

  /** Si se pagó en efectivo desde la caja. */
  @Column({ type: 'uuid', name: 'cash_movement_id', nullable: true })
  cashMovementId: string | null;

  @ManyToOne(() => CashMovement, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'cash_movement_id' })
  cashMovement: CashMovement | null;

  /** Si se pagó online vía Webpay/Mercado Pago (ej. seña de reserva online). */
  @Column({ type: 'uuid', name: 'payment_transaction_id', nullable: true })
  paymentTransactionId: string | null;

  @ManyToOne(() => PaymentTransaction, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'payment_transaction_id' })
  paymentTransaction: PaymentTransaction | null;

  @Column({
    type: 'enum',
    enum: AppointmentDepositStatus,
    enumName: 'appointment_deposit_status',
  })
  status: AppointmentDepositStatus;

  /** Solo si `status = 'REFUNDED'` y se devolvió en efectivo. */
  @Column({ type: 'uuid', name: 'resolution_cash_movement_id', nullable: true })
  resolutionCashMovementId: string | null;

  @ManyToOne(() => CashMovement, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'resolution_cash_movement_id' })
  resolutionCashMovement: CashMovement | null;

  @Column({ type: 'uuid', name: 'user_id' })
  userId: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'user_id' })
  user: User;

  @CreateDateColumn({ type: 'timestamp', name: 'created_at' })
  createdAt: Date;
}
