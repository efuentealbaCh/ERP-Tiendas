import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Product } from './entities/product.entity';

/**
 * Servicio placeholder: sin lógica de negocio todavía.
 */
@Injectable()
export class ProductsService {
  constructor(
    @InjectRepository(Product)
    private readonly productsRepository: Repository<Product>,
  ) {}

  async findById(id: string): Promise<Product | null> {
    return this.productsRepository.findOneBy({ id });
  }
}
