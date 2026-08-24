import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Sale } from './entities/sale.entity';

/**
 * Servicio placeholder: el flujo de registro de venta (transacción ACID
 * con QueryRunner + movimientos de kardex) se implementa en una iteración
 * siguiente, no en este bootstrap.
 */
@Injectable()
export class SalesService {
  constructor(
    @InjectRepository(Sale)
    private readonly salesRepository: Repository<Sale>,
  ) {}

  async findById(id: string): Promise<Sale | null> {
    return this.salesRepository.findOneBy({ id });
  }
}
