import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Supplier } from './entities/supplier.entity';

/**
 * Servicio placeholder: la recepción de una orden de compra (transacción
 * ACID que genera movimientos `IN` en el kardex) se implementa cuando se
 * aborde el módulo `purchases` en detalle, no en este bootstrap.
 */
@Injectable()
export class PurchasesService {
  constructor(
    @InjectRepository(Supplier)
    private readonly suppliersRepository: Repository<Supplier>,
  ) {}

  async findSupplierById(id: string): Promise<Supplier | null> {
    return this.suppliersRepository.findOneBy({ id });
  }
}
