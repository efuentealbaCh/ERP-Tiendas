import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { InventoryKardex } from './entities/inventory-kardex.entity';
import { InventoryKardexService } from './inventory-kardex.service';

@Module({
  imports: [TypeOrmModule.forFeature([InventoryKardex])],
  providers: [InventoryKardexService],
  // Solo se exporta el service (no TypeOrmModule): evita que otros módulos
  // inyecten el Repository crudo y terminen haciendo update/delete sobre
  // una tabla que debe ser insert-only.
  exports: [InventoryKardexService],
})
export class InventoryModule {}
