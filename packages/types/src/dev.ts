/**
 * Cuentas de desarrollo que crea `bun run dev:seed`, una por rol. La clave es
 * pública a propósito: solo existen en la base local.
 */
export const DEV_PASSWORD = 'clave publica de desarrollo';

export const DEV_ACCOUNTS = [
  { key: 'owner', label: 'Dueño', email: 'dueno@dev.test' },
  { key: 'manager', label: 'Administrador', email: 'admin@dev.test' },
  { key: 'cashier', label: 'Cajero', email: 'cajero@dev.test' },
  { key: 'stock', label: 'Bodega', email: 'bodega@dev.test' },
  { key: 'reception', label: 'Recepción', email: 'recepcion@dev.test' },
  { key: 'professional', label: 'Profesional', email: 'profesional@dev.test' },
  { key: 'operator', label: 'Operador', email: 'operador@dev.test' },
] as const;

export type DevAccountKey = (typeof DEV_ACCOUNTS)[number]['key'];
