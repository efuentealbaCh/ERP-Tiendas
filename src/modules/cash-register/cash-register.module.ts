import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CashMovement } from './entities/cash-movement.entity';
import { CashRegister } from './entities/cash-register.entity';
import { CashShift } from './entities/cash-shift.entity';
import { CashRegisterService } from './cash-register.service';

@Module({
  imports: [TypeOrmModule.forFeature([CashRegister, CashShift, CashMovement])],
  providers: [CashRegisterService],
  exports: [CashRegisterService],
})
export class CashRegisterModule {}
