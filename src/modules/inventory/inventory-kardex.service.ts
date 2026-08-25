import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import {
  InventoryKardex,
  InventoryReferenceType,
  InventoryTransactionType,
} from './entities/inventory-kardex.entity';

export interface CreateInventoryKardexInput {
  productId: string;
  transactionType: InventoryTransactionType;
  referenceType: InventoryReferenceType;
  quantity: string;
  unitCost: string;
  referenceId?: string | null;
}

/**
 * Único punto de acceso al kardex de inventario.
 *
 * Deliberadamente NO expone `update`/`remove`: la tabla `inventory_kardex`
 * es insert-only (ver JSDoc de la entidad). Cualquier consumidor de este
 * módulo depende de este service, nunca del `Repository<InventoryKardex>`
 * crudo (no se exporta `TypeOrmModule` desde `InventoryModule`).
 */
@Injectable()
export class InventoryKardexService {
  constructor(
    @InjectRepository(InventoryKardex)
    private readonly kardexRepository: Repository<InventoryKardex>,
  ) {}

  /**
   * Inserta un movimiento de kardex. Acepta un `EntityManager` opcional
   * para poder ejecutarse dentro de una transacción (`QueryRunner`) junto
   * con otras operaciones (ej. registrar una venta), tal como exige la
   * regla de negocio de transacciones ACID del proyecto.
   */
  async create(
    input: CreateInventoryKardexInput,
    manager?: EntityManager,
  ): Promise<InventoryKardex> {
    const repository = manager
      ? manager.getRepository(InventoryKardex)
      : this.kardexRepository;
    const movement = repository.create(input);
    return repository.save(movement);
  }

  async findByProduct(productId: string): Promise<InventoryKardex[]> {
    return this.kardexRepository.find({
      where: { productId },
      order: { createdAt: 'ASC' },
    });
  }
}
