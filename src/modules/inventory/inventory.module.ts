import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { InventoryKardex } from './entities/inventory-kardex.entity';
import { StockAdjustment } from './entities/stock-adjustment.entity';
import { InventoryKardexService } from './inventory-kardex.service';

@Module({
  imports: [TypeOrmModule.forFeature([InventoryKardex, StockAdjustment])],
  providers: [InventoryKardexService],
  // Solo se exporta el service (no TypeOrmModule): evita que otros módulos
  // inyecten el Repository crudo y terminen haciendo update/delete sobre
  // tablas que deben ser insert-only (inventory_kardex, stock_adjustments).
  exports: [InventoryKardexService],
})
export class InventoryModule {}
