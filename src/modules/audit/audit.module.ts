import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditLog } from './entities/audit-log.entity';
import { AuditService } from './audit.service';

/**
 * Módulo global: `AuditService` lo consumen guards genéricos de `common/`
 * (ej. `AdminKeyGuard`) que no pertenecen a ningún módulo de dominio en
 * particular y necesitan poder auditar sin depender de imports puntuales.
 */
@Global()
@Module({
  imports: [TypeOrmModule.forFeature([AuditLog])],
  providers: [AuditService],
  exports: [AuditService],
})
export class AuditModule {}
