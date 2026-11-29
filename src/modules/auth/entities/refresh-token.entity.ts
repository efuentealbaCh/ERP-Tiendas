import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { User } from '../../users/entities/user.entity';

/**
 * Refresh token con rotación server-side (regla de "Estándares de Calidad"
 * de CLAUDE.md: "revocable en logout de verdad"). El token en sí nunca se
 * persiste en texto plano — solo su hash (`tokenHash`), mismo espíritu que
 * `passwordHash` en `User` pero con SHA-256 en vez de bcrypt: acá no hace
 * falta una función lenta/con salt, el token es un valor aleatorio de alta
 * entropía (256 bits), no una contraseña elegida por una persona.
 *
 * Rotación con detección de reuso: cada refresh exitoso marca este token
 * `revokedAt` y crea uno nuevo enlazado vía `replacedByTokenId`. Si alguien
 * intenta reusar un token ya `revokedAt` (ej. un token robado que el
 * usuario legítimo ya rotó), `AuthService.refresh()` lo interpreta como
 * señal de robo y revoca **todos** los tokens activos de ese usuario.
 */
@Entity('refresh_tokens')
export class RefreshToken {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index('IDX_refresh_tokens_user_id')
  @Column({ type: 'uuid', name: 'user_id' })
  userId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user: User;

  @Column({ type: 'varchar', name: 'token_hash', unique: true })
  tokenHash: string;

  @Column({ type: 'timestamp', name: 'expires_at' })
  expiresAt: Date;

  @Column({ type: 'timestamp', name: 'revoked_at', nullable: true })
  revokedAt: Date | null;

  /** Token que reemplazó a este en la cadena de rotación, si ya se usó. */
  @Column({ type: 'uuid', name: 'replaced_by_token_id', nullable: true })
  replacedByTokenId: string | null;

  @CreateDateColumn({ type: 'timestamp', name: 'created_at' })
  createdAt: Date;
}
