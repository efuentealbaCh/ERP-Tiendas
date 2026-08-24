import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { BusinessModule } from './entities/business-module.entity';

/**
 * Fuente de verdad de los feature flags de `business_modules`.
 * Consumido por `ModuleEnabledGuard` (common/guards) para bloquear rutas
 * de módulos de vertical deshabilitados.
 */
@Injectable()
export class BusinessConfigService {
  constructor(
    @InjectRepository(BusinessModule)
    private readonly businessModulesRepository: Repository<BusinessModule>,
  ) {}

  /**
   * Indica si un módulo está habilitado. Si el `moduleKey` no existe
   * todavía en la tabla, se considera deshabilitado por defecto (fail-closed).
   */
  async isModuleEnabled(moduleKey: string): Promise<boolean> {
    const record = await this.businessModulesRepository.findOneBy({
      moduleKey,
    });
    return record?.enabled ?? false;
  }
}
