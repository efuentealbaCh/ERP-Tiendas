/** Roles de una membresía. El operador de la plataforma no es un rol. */
export const ROLES = [
  'owner',
  'manager',
  'cashier',
  'stock',
  'reception',
  'professional',
] as const;
export type Role = (typeof ROLES)[number];

/** Módulos que cada negocio activa o desactiva. */
export const MODULE_KEYS = ['inventory', 'pos', 'agenda'] as const;
export type ModuleKey = (typeof MODULE_KEYS)[number];

/** Medios de pago de una venta. `credit` es tarjeta de crédito; `on_account` es fiado. */
export const PAYMENT_METHODS = [
  'cash',
  'debit',
  'credit',
  'transfer',
  'other',
  'on_account',
  'deposit',
] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

/** Cuerpo de toda respuesta de error de la api. El cliente decide por `code`. */
export interface ApiErrorBody {
  statusCode: number;
  code: string;
  /** Mensaje en español para mostrar a la persona. */
  message: string;
  details?: unknown;
}

export * from './jobs.js';
export * from './common.js';
export * from './errors.js';
export * from './auth.js';
export * from './businesses.js';
export * from './members.js';
export * from './platform.js';
export * from './audit.js';
export * from './catalog.js';
export * from './dashboard.js';
export * from './activity.js';
export * from './email-jobs.js';
export * from './dev.js';
