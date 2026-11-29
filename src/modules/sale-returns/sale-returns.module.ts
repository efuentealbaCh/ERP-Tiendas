import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SaleReturn } from './entities/sale-return.entity';
import { SaleReturnDetail } from './entities/sale-return-detail.entity';
import { SaleReturnsService } from './sale-returns.service';

@Module({
  imports: [TypeOrmModule.forFeature([SaleReturn, SaleReturnDetail])],
  providers: [SaleReturnsService],
  exports: [SaleReturnsService],
})
export class SaleReturnsModule {}
