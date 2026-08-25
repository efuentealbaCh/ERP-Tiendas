import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Client } from './entities/client.entity';
import { ClientCreditMovement } from './entities/client-credit-movement.entity';
import { ClientsService } from './clients.service';

@Module({
  imports: [TypeOrmModule.forFeature([Client, ClientCreditMovement])],
  providers: [ClientsService],
  exports: [ClientsService],
})
export class ClientsModule {}
