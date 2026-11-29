import { Column, Entity, OneToMany, PrimaryGeneratedColumn } from 'typeorm';
import { User } from './user.entity';

/**
 * Rol de un usuario del sistema (ej. admin, cajero, barbero).
 * No existe un módulo `roles` dedicado en la estructura del proyecto:
 * la entidad vive junto a `User` porque su ciclo de vida está acoplado.
 */
@Entity('roles')
export class Role {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar' })
  name: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @OneToMany(() => User, (user) => user.role)
  users: User[];
}
