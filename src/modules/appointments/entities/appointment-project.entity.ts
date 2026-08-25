import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Client } from '../../clients/entities/client.entity';
import { Staff } from './staff.entity';

export enum AppointmentProjectStatus {
  IN_PROGRESS = 'IN_PROGRESS',
  COMPLETED = 'COMPLETED',
  CANCELLED = 'CANCELLED',
}

/**
 * Agrupa varias `appointments` que son sesiones de un mismo trabajo
 * multi-sesión (ej. una pieza de tatuaje). Se asume un único `staff_id`
 * por proyecto: la misma persona trabaja todas las sesiones.
 */
@Entity('appointment_projects')
export class AppointmentProject {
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

  @Column({ type: 'varchar' })
  title: string;

  @Column({
    type: 'decimal',
    precision: 12,
    scale: 2,
    name: 'total_quoted_price',
    nullable: true,
  })
  totalQuotedPrice: string | null;

  @Column({
    type: 'enum',
    enum: AppointmentProjectStatus,
    enumName: 'appointment_project_status',
  })
  status: AppointmentProjectStatus;

  @CreateDateColumn({ type: 'timestamp', name: 'created_at' })
  createdAt: Date;
}
