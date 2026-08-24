import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

/** Tipo de cliente. Se modela como VARCHAR (no ENUM nativo de Postgres) por definición explícita del diccionario de datos. */
export type ClientType = 'Individual' | 'Empresa';

@Entity('clients')
export class Client {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', name: 'document_id' })
  documentId: string;

  @Column({ type: 'varchar' })
  name: string;

  @Column({ type: 'varchar' })
  type: ClientType;

  @Column({ type: 'jsonb', name: 'contact_info', nullable: true })
  contactInfo: Record<string, unknown> | null;
}
