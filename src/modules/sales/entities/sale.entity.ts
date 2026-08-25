import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { CashShift } from '../../cash-register/entities/cash-shift.entity';
import { Client } from '../../clients/entities/client.entity';
import { User } from '../../users/entities/user.entity';

export enum SaleStatus {
  COMPLETED = 'COMPLETED',
  CANCELLED = 'CANCELLED',
  PENDING = 'PENDING',
}

/**
 * Un solo método por venta, sin pago mixto por ahora. `'CREDIT'` es venta
 * a fiado (ver `ClientCreditMovement`). Agrega `CREDIT` respecto al
 * `PaymentMethod` genérico compartido por los ledgers puente.
 */
export enum SalePaymentMethod {
  CASH = 'CASH',
  CARD = 'CARD',
  TRANSFER = 'TRANSFER',
  CREDIT = 'CREDIT',
  OTHER = 'OTHER',
}

/**
 * Venta. Inmutable una vez `COMPLETED`: `total_amount` y `status` no se
 * editan retroactivamente — una reversión total o parcial se registra en
 * `sale_returns`, nunca pisando esta fila. `CANCELLED` solo aplica a una
 * venta que nunca salió de `PENDING` (regla de negocio 9 y 10).
 */
@Entity('sales')
export class Sale {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Nullable: venta sin cliente registrado / "cliente de mostrador". */
  @Column({ type: 'uuid', name: 'client_id', nullable: true })
  clientId: string | null;

  @ManyToOne(() => Client, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'client_id' })
  client: Client | null;

  @Column({ type: 'uuid', name: 'user_id' })
  userId: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'user_id' })
  user: User;

  /** Toda venta requiere un turno de caja abierto (regla de negocio 9). */
  @Column({ type: 'uuid', name: 'cash_shift_id' })
  cashShiftId: string;

  @ManyToOne(() => CashShift, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'cash_shift_id' })
  cashShift: CashShift;

  @Column({
    type: 'enum',
    enum: SalePaymentMethod,
    enumName: 'sale_payment_method',
    name: 'payment_method',
  })
  paymentMethod: SalePaymentMethod;

  /**
   * Solo aplica si `paymentMethod = 'CASH'`; monto entregado por el
   * cliente. El vuelto (`amountTendered − totalAmount`) se calcula al
   * vuelo, no se almacena.
   */
  @Column({
    type: 'decimal',
    precision: 12,
    scale: 2,
    name: 'amount_tendered',
    nullable: true,
  })
  amountTendered: string | null;

  /**
   * Obligatorio (a nivel de servicio) si alguna `sale_detail` de esta
   * venta tiene `discount_amount > 0`. El cajero (`userId`) sigue siendo
   * quien opera la venta; este usuario solo autoriza el descuento (regla
   * de negocio 13).
   */
  @Column({ type: 'uuid', name: 'discount_authorized_by', nullable: true })
  discountAuthorizedBy: string | null;

  @ManyToOne(() => User, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'discount_authorized_by' })
  discountAuthorizedByUser: User | null;

  @Column({ type: 'decimal', precision: 12, scale: 2, name: 'total_amount' })
  totalAmount: string;

  @Column({
    type: 'enum',
    enum: SaleStatus,
    enumName: 'sale_status',
  })
  status: SaleStatus;

  @CreateDateColumn({ type: 'timestamp', name: 'created_at' })
  createdAt: Date;
}
