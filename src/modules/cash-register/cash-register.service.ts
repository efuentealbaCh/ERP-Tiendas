import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CashShift } from './entities/cash-shift.entity';

/**
 * Servicio placeholder: apertura/cierre/arqueo de caja se implementa
 * cuando se aborde el módulo `cash-register` en detalle.
 */
@Injectable()
export class CashRegisterService {
  constructor(
    @InjectRepository(CashShift)
    private readonly cashShiftsRepository: Repository<CashShift>,
  ) {}

  async findById(id: string): Promise<CashShift | null> {
    return this.cashShiftsRepository.findOneBy({ id });
  }
}
