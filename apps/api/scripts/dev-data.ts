/**
 * Datos de ejemplo del negocio de prueba: catálogo, y ventas, compras, stock,
 * fiado y citas relativos a hoy. El azar sale de una semilla por día, así que
 * todo el equipo ve lo mismo. El stock cuadra: es lo comprado menos lo vendido.
 */
import { UNIT_BASE_FACTOR, type ProductUnit } from '@app/types';
import { normalizeRut, splitTax } from '@app/utils';

export const TIMEZONE = 'America/Santiago';
/** Cubre las 13 semanas del panel, las 13 anteriores y dos de margen. */
const HISTORY_DAYS = 196;
const DAY_MS = 86_400_000;

export interface SeedProduct {
  readonly name: string;
  readonly category: string;
  readonly supplier: string;
  readonly unit: ProductUnit;
  readonly price: number;
  /** Neto, por unidad de venta. */
  readonly cost: number;
  /** En unidades de venta. */
  readonly minStock: number;
  /** Qué tan seguido cae en una boleta, frente a los demás. */
  readonly weight: number;
  /** Días que dura desde que llega, si vence. */
  readonly shelfDays?: number;
}

export interface SeedService {
  readonly name: string;
  readonly category: string;
  readonly price: number;
  readonly minutes: number;
}

interface SeedSupplier {
  readonly name: string;
  readonly rut: string;
  /** Días en que pasa: 0 es domingo. */
  readonly visits: readonly number[];
}

export const STORES = [
  { name: 'Casa matriz', openedDaysAgo: HISTORY_DAYS, dailySales: 44 },
  // Reciente: su período anterior va vacío o a medias.
  { name: 'Sucursal Ñuñoa', openedDaysAgo: 38, dailySales: 18 },
] as const;

export const SUPPLIERS: readonly SeedSupplier[] = [
  { name: 'Distribuidora Los Andes', rut: '76.543.210-3', visits: [1, 4] },
  { name: 'Lácteos del Sur', rut: '77.120.450-3', visits: [2, 5] },
  { name: 'Panificadora San José', rut: '78.904.330-2', visits: [1, 3, 5, 6] },
  { name: 'Feria Mayorista Lo Valledor', rut: '79.650.120-0', visits: [2, 6] },
  {
    name: 'Comercializadora de Artículos de Aseo y Hogar Ñandú Limitada',
    rut: '76.018.775-5',
    visits: [3],
  },
];

const product = (
  category: string,
  supplier: string,
  unit: ProductUnit,
  rows: readonly (readonly [
    name: string,
    price: number,
    cost: number,
    minStock: number,
    weight: number,
    shelfDays?: number,
  ])[],
): SeedProduct[] =>
  rows.map(([name, price, cost, minStock, weight, shelfDays]) => ({
    name,
    category,
    supplier,
    unit,
    price,
    cost,
    minStock,
    weight,
    shelfDays,
  }));

export const PRODUCTS: readonly SeedProduct[] = [
  ...product('Bebidas', 'Distribuidora Los Andes', 'unit', [
    ['Agua mineral 1,6 L', 990, 520, 12, 7],
    ['Jugo de naranja 1 L', 1490, 830, 10, 5, 90],
    ['Bebida cola 2 L', 2390, 1390, 18, 12],
    ['Bebida cola 350 ml', 890, 470, 24, 9],
    ['Cerveza rubia 470 ml', 1290, 720, 24, 10],
  ]),
  ...product('Abarrotes', 'Distribuidora Los Andes', 'unit', [
    ['Arroz grado 1, 1 kg', 1590, 980, 12, 7],
    ['Azúcar granulada 1 kg', 1390, 850, 10, 5],
    ['Café instantáneo 170 g', 4990, 3050, 6, 3],
    ['Aceite vegetal 900 ml', 2490, 1540, 10, 5],
    ['Fideos espagueti 400 g', 990, 560, 15, 7],
    ['Atún en lata 160 g', 1490, 860, 12, 5],
    ['Salsa de tomate 200 g', 590, 310, 20, 6],
  ]),
  ...product('Lácteos', 'Lácteos del Sur', 'unit', [
    ['Leche entera 1 L', 1190, 760, 24, 14, 45],
    ['Yogur frutilla 125 g', 390, 210, 24, 9, 25],
    ['Mantequilla 250 g', 2790, 1750, 8, 4, 60],
  ]),
  ...product('Fiambrería', 'Lácteos del Sur', 'kg', [
    ['Queso gauda laminado', 9990, 6200, 3, 9, 20],
    ['Jamón de pierna', 7990, 4700, 3, 7, 15],
  ]),
  ...product('Panadería', 'Panificadora San José', 'kg', [
    ['Marraqueta', 2290, 1210, 8, 30, 2],
    ['Hallulla', 2390, 1260, 6, 22, 2],
  ]),
  ...product('Frutas y verduras', 'Feria Mayorista Lo Valledor', 'kg', [
    ['Tomate', 1790, 960, 6, 11, 8],
    ['Papa', 1290, 640, 10, 9, 30],
    ['Plátano', 1490, 820, 6, 9, 7],
    ['Palta hass', 5990, 3650, 4, 7, 7],
  ]),
  ...product(
    'Aseo',
    'Comercializadora de Artículos de Aseo y Hogar Ñandú Limitada',
    'unit',
    [
      ['Detergente líquido 3 L', 7990, 4900, 5, 2],
      ['Papel higiénico doble hoja, 12 rollos', 5490, 3350, 8, 4],
      ['Lavalozas 750 ml', 1990, 1130, 8, 3],
    ],
  ),
  ...product('Confites', 'Distribuidora Los Andes', 'unit', [
    ['Chocolate de leche 100 g', 1890, 1080, 10, 6, 180],
    ['Papas fritas 200 g', 2190, 1280, 12, 7, 90],
    ['Galletas de avena 150 g', 1090, 610, 12, 5, 120],
  ]),
];

export const SERVICES: readonly SeedService[] = [
  { name: 'Corte de pelo', category: 'Peluquería', price: 9000, minutes: 45 },
  { name: 'Coloración', category: 'Peluquería', price: 32_000, minutes: 120 },
];

/** Un ítem se nombra por su posición en `[...PRODUCTS, ...SERVICES]`. */
const COLORING = PRODUCTS.length + 1;
const HAIRCUT = PRODUCTS.length;

export const CUSTOMERS = [
  { name: 'Rosa Contreras', phone: '+56987654321', creditLimit: 60_000 },
  { name: 'Manuel Ibáñez', phone: '+56976543210', creditLimit: 40_000 },
  { name: 'Carmen Núñez', phone: null, creditLimit: 30_000 },
  { name: 'Junta de Vecinos 14', phone: '+56965432109', creditLimit: 120_000 },
  { name: 'Francisca Araya', phone: '+56954321098', creditLimit: null },
  { name: 'Daniela Peña', phone: '+56943210987', creditLimit: null },
  { name: 'Ignacio Muñoz', phone: '+56932109876', creditLimit: null },
  { name: 'Valentina Soto', phone: '+56921098765', creditLimit: null },
] as const;
const CREDIT_CUSTOMERS = CUSTOMERS.filter((c) => c.creditLimit !== null).length;

/** Hora de Chile, `AAAA-MM-DD HH:MM`. */
type LocalTime = string;

interface SeedDocument {
  readonly store: number;
  readonly at: LocalTime;
  readonly net: number;
  readonly tax: number;
  readonly total: number;
}

export interface SeedSale extends SeedDocument {
  readonly customer: number | null;
  readonly voided: boolean;
  readonly lines: readonly {
    readonly item: number;
    /** En unidad base. */
    readonly quantity: number;
    readonly total: number;
  }[];
}

export interface SeedReceipt extends SeedDocument {
  readonly supplier: number;
  readonly document: string;
  readonly lines: readonly {
    readonly item: number;
    /** En unidad base. */
    readonly quantity: number;
    readonly expiresOn: string | null;
  }[];
}

export interface SeedData {
  readonly sales: SeedSale[];
  readonly receipts: SeedReceipt[];
  /** `[local][producto]`, en unidad base. */
  readonly stock: number[][];
  readonly movements: {
    readonly customer: number;
    readonly kind: 'charge' | 'payment';
    readonly amount: number;
    readonly at: LocalTime;
  }[];
  readonly appointments: {
    readonly item: number;
    readonly customer: number;
    readonly at: LocalTime;
    readonly status: string;
  }[];
}

/** Azar repetible (mulberry32) a partir de un texto. */
function randomFrom(text: string) {
  let state = Number(Bun.hash.crc32(text));
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
  return {
    chance: (probability: number) => next() < probability,
    between: (min: number, max: number) =>
      min + Math.floor(next() * (max - min + 1)),
    /** El índice elegido según su peso. */
    weighted: (weights: readonly number[]) => {
      let left = next() * weights.reduce((sum, weight) => sum + weight, 0);
      const index = weights.findIndex((weight) => (left -= weight) < 0);
      return index === -1 ? weights.length - 1 : index;
    },
  };
}
type Random = ReturnType<typeof randomFrom>;

/** Boletas por hora, de 9 a 21: sube al almuerzo y a la salida del trabajo. */
const HOURS = [3, 4, 5, 7, 9, 7, 4, 4, 6, 10, 12, 8, 4];
/** De domingo a sábado. */
const WEEKDAYS = [0.95, 0.8, 0.85, 0.9, 1, 1.25, 1.45];
/** Feriados irrenunciables: no se abre. */
const CLOSED = ['01-01', '05-01', '09-18', '09-19', '12-25'];

const pad = (value: number) => String(value).padStart(2, '0');
const time = (day: string, hour: number, minute: number): LocalTime =>
  `${day} ${pad(hour)}:${pad(minute)}`;
const addDays = (day: string, days: number) =>
  new Date(Date.parse(day) + days * DAY_MS).toISOString().slice(0, 10);
const weekdayOf = (day: string) => new Date(day).getUTCDay();

function localNow(now: Date): LocalTime {
  // `sv-SE` escribe `AAAA-MM-DD HH:MM`.
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: TIMEZONE,
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(now);
}

/** Cuánto lleva alguien: gramos en lo que se pesa, pocas unidades en el resto. */
function basketQuantity(random: Random, { unit, price }: SeedProduct): number {
  if (unit !== 'unit') {
    return random.between(price > 5000 ? 3 : 8, price > 5000 ? 10 : 30) * 50;
  }
  return [1, 2, 3, 6][random.weighted([70, 20, 7, 3])]!;
}

function buildSale(
  random: Random,
  store: number,
  at: LocalTime,
  /** Se descuenta de aquí: nadie se lleva lo que no hay. */
  stock: number[],
): SeedSale | null {
  const lines: { item: number; quantity: number; total: number }[] = [];
  if (store === 0 && random.chance(0.06)) {
    const item = random.chance(0.15) ? COLORING : HAIRCUT;
    const { price } = SERVICES[item - PRODUCTS.length]!;
    lines.push({ item, quantity: 1, total: price });
  } else {
    const weights = PRODUCTS.map((item) => item.weight);
    const size = 1 + random.weighted([24, 26, 20, 14, 9, 7]);
    for (let n = 0; n < size; n += 1) {
      const item = random.weighted(weights);
      weights[item] = 0;
      const quantity = basketQuantity(random, PRODUCTS[item]!);
      if (stock[item]! < quantity) continue;
      const { price, unit } = PRODUCTS[item]!;
      const total = Math.round((price * quantity) / UNIT_BASE_FACTOR[unit]);
      lines.push({ item, quantity, total });
    }
  }
  if (lines.length === 0) return null;

  const voided = random.chance(0.015);
  const customer =
    !voided && random.chance(0.03)
      ? random.between(0, CREDIT_CUSTOMERS - 1)
      : null;
  const total = lines.reduce((sum, line) => sum + line.total, 0);
  const { net, tax } = splitTax(total, 19);
  return { store, at, net, tax, total, customer, voided, lines };
}

/**
 * El proveedor no los trajo la última semana. Así el seed deja productos bajo su
 * mínimo en cualquier fecha, sin depender del azar.
 */
const SHORTAGE_DAYS = 7;
const SHORTAGES = [
  'Café instantáneo 170 g',
  'Fideos espagueti 400 g',
  'Bebida cola 350 ml',
  'Leche entera 1 L',
  'Palta hass',
];

/** El proveedor repone hasta la próxima visita, con algo de holgura. */
function buildReceipt(
  random: Random,
  store: number,
  day: string,
  supplier: number,
  stock: readonly number[],
  dailyUse: readonly number[],
  missingItems: readonly string[],
): SeedReceipt | null {
  const { name, visits } = SUPPLIERS[supplier]!;
  const daysBetweenVisits = 7 / visits.length;
  const lines = PRODUCTS.flatMap((item, index) => {
    if (item.supplier !== name || missingItems.includes(item.name)) return [];
    const factor = UNIT_BASE_FACTOR[item.unit];
    const target =
      item.minStock * factor + dailyUse[index]! * daysBetweenVisits * 1.3;
    const missing = target - stock[index]!;
    // A veces no lo trae.
    if (missing < target * 0.35 || random.chance(0.12)) return [];
    // Se pide por cajas de 6, o por kilos enteros.
    const pack = item.unit === 'unit' ? 6 : factor;
    return [
      {
        item: index,
        quantity: Math.ceil(missing / pack) * pack,
        expiresOn: item.shelfDays ? addDays(day, item.shelfDays) : null,
      },
    ];
  });
  if (lines.length === 0) return null;
  const net = lines.reduce((sum, { item, quantity }) => {
    const { cost, unit } = PRODUCTS[item]!;
    return sum + Math.round((cost * quantity) / UNIT_BASE_FACTOR[unit]);
  }, 0);
  const tax = Math.round(net * 0.19);
  return {
    store,
    supplier,
    at: time(day, 8, random.between(0, 59)),
    document: String(random.between(100_000, 999_999)),
    net,
    tax,
    total: net + tax,
    lines,
  };
}

/** Lo que se espera vender al día de cada producto, en unidad base. */
function expectedDailyUse(dailySales: number): number[] {
  const weight = PRODUCTS.reduce((sum, item) => sum + item.weight, 0);
  return PRODUCTS.map((item) => {
    const linesPerSale = 2.7;
    const quantity = item.unit === 'unit' ? 1.5 : item.price > 5000 ? 325 : 950;
    return (dailySales * linesPerSale * quantity * item.weight) / weight;
  });
}

function buildAppointments(today: string): SeedData['appointments'] {
  const appointments: SeedData['appointments'] = [];
  for (let offset = -14; offset <= 14; offset += 1) {
    const day = addDays(today, offset);
    if (weekdayOf(day) === 0 || CLOSED.includes(day.slice(5))) continue;
    const random = randomFrom(`citas ${day}`);
    for (const hour of [10, 12, 15, 17, 19]) {
      if (random.chance(0.3)) continue;
      const past = [70, 0, 0, 15, 15];
      const future = [0, 60, 30, 10, 0];
      const weights = offset < 0 ? past : future;
      appointments.push({
        item: random.chance(0.2) ? COLORING : HAIRCUT,
        customer: random.between(CREDIT_CUSTOMERS, CUSTOMERS.length - 1),
        at: time(day, hour, random.chance(0.5) ? 0 : 30),
        status: ['completed', 'booked', 'confirmed', 'cancelled', 'no_show'][
          random.weighted(weights)
        ]!,
      });
    }
  }
  return appointments;
}

export function buildDevData(now: Date): SeedData {
  const current = localNow(now);
  const today = current.slice(0, 10);
  const sales: SeedSale[] = [];
  const receipts: SeedReceipt[] = [];
  const movements: SeedData['movements'] = [];
  const balances = CUSTOMERS.map(() => 0);

  const stock = STORES.map(({ openedDaysAgo, dailySales }, store) => {
    const dailyUse = expectedDailyUse(dailySales);
    const levels = PRODUCTS.map(() => 0);
    for (let offset = -openedDaysAgo; offset <= 0; offset += 1) {
      const day = addDays(today, offset);
      if (CLOSED.includes(day.slice(5))) continue;
      const weekday = weekdayOf(day);
      const random = randomFrom(`${store} ${day}`);

      SUPPLIERS.forEach(({ visits }, supplier) => {
        // El primer día llega todo para abrir.
        if (offset !== -openedDaysAgo && !visits.includes(weekday)) return;
        const receipt = buildReceipt(
          random,
          store,
          day,
          supplier,
          levels,
          dailyUse,
          offset > -SHORTAGE_DAYS ? SHORTAGES : [],
        );
        if (!receipt || receipt.at > current) return;
        receipts.push(receipt);
        for (const line of receipt.lines) levels[line.item]! += line.quantity;
      });

      const monthDay = Number(day.slice(8));
      const payday = monthDay >= 28 || monthDay <= 5 ? 1.15 : 1;
      const growth = 1 + ((offset + HISTORY_DAYS) / HISTORY_DAYS) * 0.18;
      const count = Math.round(
        dailySales *
          WEEKDAYS[weekday]! *
          payday *
          growth *
          (random.between(85, 115) / 100),
      );
      const times = Array.from({ length: count }, () =>
        time(day, 9 + random.weighted(HOURS), random.between(0, 59)),
      ).sort();
      for (const at of times) {
        // Lo de hoy, solo hasta esta hora.
        if (at > current) break;
        const sale = buildSale(random, store, at, levels);
        if (!sale) continue;
        sales.push(sale);
        if (sale.voided) continue;
        for (const { item, quantity } of sale.lines) {
          if (item < PRODUCTS.length) levels[item]! -= quantity;
        }
      }
    }
    return levels;
  });

  // El fiado, en orden: un cargo que pasa el límite se paga antes.
  const credit = sales
    .map((sale, index) => ({ sale, index }))
    .filter(({ sale }) => sale.customer !== null)
    .sort((a, b) => a.sale.at.localeCompare(b.sale.at));
  for (const { sale, index } of credit) {
    const customer = sale.customer!;
    const limit = CUSTOMERS[customer]!.creditLimit!;
    if (sale.total > limit) {
      sales[index] = { ...sale, customer: null };
      continue;
    }
    if (balances[customer]! + sale.total > limit * 0.8) {
      const amount = balances[customer]!;
      if (amount > 0) {
        movements.push({ customer, kind: 'payment', amount, at: sale.at });
        balances[customer] = 0;
      }
    }
    movements.push({
      customer,
      kind: 'charge',
      amount: sale.total,
      at: sale.at,
    });
    balances[customer]! += sale.total;
  }

  return {
    sales,
    receipts,
    stock,
    movements,
    appointments: buildAppointments(today),
  };
}

export const supplierRut = ({ name, rut }: SeedSupplier): string => {
  const normalized = normalizeRut(rut);
  if (!normalized) throw new Error(`RUT inválido en el seed: ${name}`);
  return normalized;
};
