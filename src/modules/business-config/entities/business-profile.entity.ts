import {
  Column,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/**
 * Identidad visual del negocio (logo, nombre, colores) — gestionable
 * únicamente desde el panel de administración protegido (regla de
 * negocio 7 y 16). No confundir con `clients`.
 *
 * **Tabla singleton**: al ser single-tenant existe siempre a lo sumo una
 * fila; no hay constraint de BD que lo fuerce, se garantiza a nivel de
 * servicio (`BusinessConfigService.updateProfile()` crea la fila recién
 * en el primer PATCH — no hay seed en la migración — y a partir de ahí
 * siempre actualiza esa única fila, nunca inserta una segunda).
 */
@Entity('business_profile')
export class BusinessProfile {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', name: 'business_name' })
  businessName: string;

  /** Razón social, puede diferir del nombre comercial. */
  @Column({ type: 'varchar', name: 'legal_name', nullable: true })
  legalName: string | null;

  /** RUT del negocio. */
  @Column({ type: 'varchar', name: 'tax_id', nullable: true })
  taxId: string | null;

  /**
   * Ruta relativa dentro del volumen de Docker; `NULL` usa el logo por
   * defecto embebido en el frontend, nunca un placeholder en BD.
   */
  @Column({ type: 'varchar', name: 'logo_path', nullable: true })
  logoPath: string | null;

  /** Hex, ej. '#1A73E8'. El frontend lo convierte a HSL para shadcn/ui — nunca se guarda pre-convertido. */
  @Column({ type: 'varchar', name: 'primary_color', nullable: true })
  primaryColor: string | null;

  @Column({ type: 'varchar', name: 'secondary_color', nullable: true })
  secondaryColor: string | null;

  @Column({ type: 'text', nullable: true })
  address: string | null;

  @Column({ type: 'varchar', nullable: true })
  phone: string | null;

  @Column({ type: 'varchar', nullable: true })
  email: string | null;

  @UpdateDateColumn({ type: 'timestamp', name: 'updated_at' })
  updatedAt: Date;
}
