import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Appointment } from './entities/appointment.entity';

/**
 * Servicio placeholder: la agenda (disponibilidad, no-solape de horario,
 * reserva online, señas) se implementa cuando se aborde el módulo
 * `appointments` en detalle, no en este bootstrap.
 */
@Injectable()
export class AppointmentsService {
  constructor(
    @InjectRepository(Appointment)
    private readonly appointmentsRepository: Repository<Appointment>,
  ) {}

  async findById(id: string): Promise<Appointment | null> {
    return this.appointmentsRepository.findOneBy({ id });
  }
}
