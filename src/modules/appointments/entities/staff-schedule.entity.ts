import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Staff } from './staff.entity';

/**
 * Disponibilidad semanal recurrente de un `staff`. Pendiente para más
 * adelante: excepciones puntuales como vacaciones/feriados — no modelado
 * aún, solo el horario recurrente.
 */
@Entity('staff_schedules')
export class StaffSchedule {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'staff_id' })
  staffId: string;

  @ManyToOne(() => Staff, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'staff_id' })
  staff: Staff;

  /** 0-6 (domingo a sábado, o convención equivalente definida a nivel de servicio). */
  @Column({ type: 'smallint', name: 'day_of_week' })
  dayOfWeek: number;

  @Column({ type: 'time', name: 'start_time' })
  startTime: string;

  @Column({ type: 'time', name: 'end_time' })
  endTime: string;
}
