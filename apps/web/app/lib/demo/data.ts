/*
 * DATOS DE EJEMPLO, ficticios, solo para la plantilla de interfaz.
 * Cada fase reemplaza su parte por llamadas a la api y borra lo que sobre.
 */
import type { Role } from '@app/types';

export const DEMO_BUSINESS = {
  name: 'Comercial de ejemplo',
  store: 'Local Centro',
};

export const ROLE_LABELS: Record<Role, string> = {
  owner: 'Dueño',
  manager: 'Administrador',
  cashier: 'Cajero',
  stock: 'Bodega',
  reception: 'Recepción',
  professional: 'Profesional',
};

export const PRODUCTS = [
  {
    id: 'p1',
    name: 'Pan amasado (unidad)',
    price: 350,
    stock: 42,
    minStock: 20,
  },
  { id: 'p2', name: 'Leche entera 1 L', price: 1190, stock: 8, minStock: 12 },
  { id: 'p3', name: 'Bebida cola 1,5 L', price: 1890, stock: 36, minStock: 10 },
  { id: 'p4', name: 'Arroz grado 1, 1 kg', price: 1485, stock: 3, minStock: 8 },
  {
    id: 'p5',
    name: 'Aceite vegetal 900 ml',
    price: 2247,
    stock: 19,
    minStock: 6,
  },
  { id: 'p6', name: 'Huevos (docena)', price: 3290, stock: 14, minStock: 6 },
];

export const APPOINTMENTS = [
  {
    id: 'a1',
    time: '09:30',
    customer: 'Cliente Uno',
    service: 'Corte clásico',
    resource: 'Profesional A',
    status: 'Confirmada',
    note: '',
  },
  {
    id: 'a2',
    time: '10:15',
    customer: 'Cliente Dos',
    service: 'Manicure',
    resource: 'Profesional B',
    status: 'Agendada',
    note: '',
  },
  {
    id: 'a3',
    time: '11:00',
    customer: 'Cliente Tres',
    service: 'Tatuaje, sesión 2',
    resource: 'Profesional A',
    status: 'En atención',
    note: 'Seña retenida $30.000',
  },
  {
    id: 'a4',
    time: '12:30',
    customer: 'Cliente Cuatro',
    service: 'Pedicure',
    resource: 'Profesional B',
    status: 'Agendada',
    note: '',
  },
];

export const CUSTOMERS = [
  {
    id: 'c1',
    name: 'Cliente Uno',
    phone: '+56 9 0000 0001',
    creditLimit: 50000,
    balance: 12400,
  },
  {
    id: 'c2',
    name: 'Cliente Dos',
    phone: '+56 9 0000 0002',
    creditLimit: null,
    balance: 0,
  },
  {
    id: 'c3',
    name: 'Cliente Tres',
    phone: '+56 9 0000 0003',
    creditLimit: 30000,
    balance: 28900,
  },
];

export const MEMBERS: {
  id: string;
  name: string;
  email: string;
  roles: Role[];
  stores: string;
  pending: boolean;
}[] = [
  {
    id: 'm1',
    name: 'Persona Dueña',
    email: 'duena@example.com',
    roles: ['owner'],
    stores: 'Todos',
    pending: false,
  },
  {
    id: 'm2',
    name: 'Persona Cajera',
    email: 'caja@example.com',
    roles: ['cashier'],
    stores: 'Local Centro',
    pending: false,
  },
  {
    id: 'm3',
    name: 'Invitación enviada',
    email: 'bodega@example.com',
    roles: ['stock'],
    stores: 'Local Centro',
    pending: true,
  },
];

export const AUDIT_ENTRIES = [
  {
    id: 'e1',
    at: '30-11 11:42',
    actor: 'Persona Cajera',
    authorizedBy: 'Persona Dueña',
    action: 'Descuento en venta',
    detail: 'Descuento de $500',
  },
  {
    id: 'e2',
    at: '30-11 10:05',
    actor: 'Persona Dueña',
    authorizedBy: null,
    action: 'Límite de fiado',
    detail: 'De $30.000 a $50.000',
  },
  {
    id: 'e3',
    at: '30-11 09:12',
    actor: 'Persona Cajera',
    authorizedBy: null,
    action: 'Seña recibida',
    detail: '$30.000 en efectivo',
  },
];
