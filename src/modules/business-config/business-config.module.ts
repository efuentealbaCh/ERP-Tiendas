import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BusinessModule } from './entities/business-module.entity';
import { BusinessConfigService } from './business-config.service';

/**
 * Módulo global: `ModuleEnabledGuard` (common/guards) necesita
 * `BusinessConfigService` para proteger rutas de cualquier módulo de
 * dominio, sin que cada uno tenga que importar `business-config` a mano.
 */
@Global()
@Module({
  imports: [TypeOrmModule.forFeature([BusinessModule])],
  providers: [BusinessConfigService],
  exports: [BusinessConfigService],
})
export class BusinessConfigModule {}
