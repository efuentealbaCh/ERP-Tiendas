import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Client } from '../../clients/entities/client.entity';
import { Sale } from '../../sales/entities/sale.entity';
import { AppointmentProject } from './appointment-project.entity';
import { Service } from './service.entity';
import { Staff } from './staff.entity';

export enum AppointmentStatus {
  SCHEDULED = 'SCHEDULED',
  CONFIRMED = 'CONFIRMED',
  IN_PROGRESS = 'IN_PROGRESS',
  COMPLETED = 'COMPLETED',
  CANCELLED = 'CANCELLED',
  NO_SHOW = 'NO_SHOW',
}

/** Trazabilidad de si la agendó un empleado o el propio cliente desde la reserva online. */
export enum AppointmentSource {
  STAFF = 'STAFF',
  PUBLIC_BOOKING = 'PUBLIC_BOOKING',
}

/**
 * Cita agendada. No se permite solapar horario del mismo `staff_id`
 * (constraint de exclusión por rango de tiempo a nivel de BD, ej.
 * `EXCLUDE USING gist`, o validación de servicio equivalente — ver
 * migración y regla de negocio 17).
 *
 * `client_id` es obligatorio (a diferencia de `sales.client_id`, que
 * admite venta de mostrador).
 */
@Entity('appointments')
export class Appointment {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'client_id' })
  clientId: string;

  @ManyToOne(() => Client, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'client_id' })
  client: Client;

  @Column({ type: 'uuid', name: 'staff_id' })
  staffId: string;

  @ManyToOne(() => Staff, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'staff_id' })
  staff: Staff;

  @Column({ type: 'uuid', name: 'service_id' })
  serviceId: string;

  @ManyToOne(() => Service, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'service_id' })
  service: Service;

  /** Solo si es una sesión de un trabajo multi-sesión. */
  @Column({ type: 'uuid', name: 'project_id', nullable: true })
  projectId: string | null;

  @ManyToOne(() => AppointmentProject, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'project_id' })
  project: AppointmentProject | null;

  @Column({ type: 'timestamp', name: 'scheduled_start' })
  scheduledStart: Date;

  /** Puede diferir de `services.default_duration_minutes`, ajustable por cita. */
  @Column({ type: 'timestamp', name: 'scheduled_end' })
  scheduledEnd: Date;

  /** Precio específico de esta cita si difiere de `services.default_price`. */
  @Column({
    type: 'decimal',
    precision: 12,
    scale: 2,
    name: 'price_quoted',
    nullable: true,
  })
  priceQuoted: string | null;

  @Column({
    type: 'enum',
    enum: AppointmentStatus,
    enumName: 'appointment_status',
  })
  status: AppointmentStatus;

  @Column({
    type: 'enum',
    enum: AppointmentSource,
    enumName: 'appointment_source',
    default: AppointmentSource.STAFF,
  })
  source: AppointmentSource;

  /** La venta generada al cobrar; `NULL` hasta que el servicio se completa y se cobra. */
  @Column({ type: 'uuid', name: 'sale_id', nullable: true })
  saleId: string | null;

  @ManyToOne(() => Sale, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'sale_id' })
  sale: Sale | null;

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  @CreateDateColumn({ type: 'timestamp', name: 'created_at' })
  createdAt: Date;
}
