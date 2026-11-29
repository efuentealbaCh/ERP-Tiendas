import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { AuditAction, AuditLog } from './entities/audit-log.entity';

export interface CreateAuditLogInput {
  tableName: string;
  recordId: string;
  action: AuditAction;
  oldData?: Record<string, unknown> | null;
  newData?: Record<string, unknown> | null;
  userId?: string | null;
}

/**
 * Punto único de escritura de `audit_logs`. Otros módulos (ej. guards
 * genéricos como `AdminKeyGuard`) dependen de este service en vez de
 * inyectar el repositorio de auditoría directamente.
 */
@Injectable()
export class AuditService {
  constructor(
    @InjectRepository(AuditLog)
    private readonly auditLogRepository: Repository<AuditLog>,
  ) {}

  async record(
    input: CreateAuditLogInput,
    manager?: EntityManager,
  ): Promise<AuditLog> {
    const repository = manager
      ? manager.getRepository(AuditLog)
      : this.auditLogRepository;
    const entry = repository.create(input);
    return repository.save(entry);
  }
}
