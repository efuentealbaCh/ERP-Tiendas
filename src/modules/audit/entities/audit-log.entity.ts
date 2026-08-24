import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { User } from '../../users/entities/user.entity';

export enum AuditAction {
  INSERT = 'INSERT',
  UPDATE = 'UPDATE',
  DELETE = 'DELETE',
}

/**
 * Registro de auditoría genérico sobre cualquier tabla del sistema.
 * También se usa para registrar intentos de acceso al panel de administración
 * (`table_name = 'admin_panel'`), tanto éxitos como fallos, según la regla de
 * negocio "Panel de Administración Protegido" del proyecto.
 */
@Entity('audit_logs')
export class AuditLog {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', name: 'table_name' })
  tableName: string;

  @Column({ type: 'varchar', name: 'record_id' })
  recordId: string;

  @Column({
    type: 'enum',
    enum: AuditAction,
    enumName: 'audit_action',
  })
  action: AuditAction;

  @Column({ type: 'jsonb', name: 'old_data', nullable: true })
  oldData: Record<string, unknown> | null;

  @Column({ type: 'jsonb', name: 'new_data', nullable: true })
  newData: Record<string, unknown> | null;

  @Column({ type: 'uuid', name: 'user_id', nullable: true })
  userId: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'user_id' })
  user: User | null;

  @CreateDateColumn({ type: 'timestamp' })
  timestamp: Date;
}
