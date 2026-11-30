/*
 * DATOS DE EJEMPLO, ficticios, solo para las secciones de fases futuras (caja,
 * inventario, agenda, clientes e inicio). Las pantallas conectadas a la api no
 * pueden importar este archivo. Cada fase reemplaza su parte y la borra.
 */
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
