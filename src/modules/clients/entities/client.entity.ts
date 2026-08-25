import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

/** Tipo de cliente. Se modela como VARCHAR (no ENUM nativo de Postgres) por definición explícita del diccionario de datos. */
export type ClientType = 'Individual' | 'Empresa';

@Entity('clients')
export class Client {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /**
   * Nullable a propósito: no se exige a un cliente informal de mostrador,
   * solo a clientes tipo 'Empresa' o cuando el negocio decida pedirlo
   * (validado a nivel de servicio, no de constraint de BD).
   */
  @Column({ type: 'varchar', name: 'document_id', nullable: true })
  documentId: string | null;

  /** Nombre y apellido en un solo campo, sin separar — alcanza para identificar informalmente. */
  @Column({ type: 'varchar' })
  name: string;

  @Column({ type: 'varchar' })
  type: ClientType;

  @Column({ type: 'jsonb', name: 'contact_info', nullable: true })
  contactInfo: Record<string, unknown> | null;

  /**
   * Columna propia (no solo dentro de `contactInfo`) porque la reserva
   * online y futuros recordatorios necesitan buscarlo/indexarlo.
   */
  @Column({ type: 'varchar', nullable: true })
  phone: string | null;

  /**
   * `NULL` = fiado no habilitado para este cliente. Un valor define el
   * tope de deuda permitido (ver `ClientCreditMovement` y regla de
   * negocio 14).
   */
  @Column({
    type: 'decimal',
    precision: 12,
    scale: 2,
    name: 'credit_limit',
    nullable: true,
  })
  creditLimit: string | null;
}
