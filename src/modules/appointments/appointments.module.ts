import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppointmentDeposit } from './entities/appointment-deposit.entity';
import { AppointmentProject } from './entities/appointment-project.entity';
import { Appointment } from './entities/appointment.entity';
import { PaymentTransaction } from './entities/payment-transaction.entity';
import { Service } from './entities/service.entity';
import { StaffSchedule } from './entities/staff-schedule.entity';
import { Staff } from './entities/staff.entity';
import { AppointmentsService } from './appointments.service';

/**
 * Módulo de agenda/citas (vertical barbería, feature flag `appointments`
 * en `business_modules`). Sin controllers todavía: solo registro de
 * entidades, la lógica de negocio (disponibilidad, no-solape, reserva
 * online, pasarela de pago) se implementa en otra iteración.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      Service,
      Staff,
      StaffSchedule,
      AppointmentProject,
      Appointment,
      AppointmentDeposit,
      PaymentTransaction,
    ]),
  ],
  providers: [AppointmentsService],
  exports: [AppointmentsService],
})
export class AppointmentsModule {}
