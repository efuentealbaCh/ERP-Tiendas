import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { SaleReturn } from './entities/sale-return.entity';

/**
 * Servicio placeholder: el flujo completo de devolución (transacción ACID
 * con QueryRunner, movimientos `IN` de kardex condicionados a `restocked`,
 * y ajuste de `client_credit_movements` cuando `refund_method =
 * 'CREDIT_ADJUSTMENT'`) se implementa en una iteración siguiente.
 */
@Injectable()
export class SaleReturnsService {
  constructor(
    @InjectRepository(SaleReturn)
    private readonly saleReturnsRepository: Repository<SaleReturn>,
  ) {}

  async findById(id: string): Promise<SaleReturn | null> {
    return this.saleReturnsRepository.findOneBy({ id });
  }
}
