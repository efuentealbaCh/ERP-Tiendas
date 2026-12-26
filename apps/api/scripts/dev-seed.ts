/**
 * `bun run dev:seed`: un negocio de prueba con dos locales, los tres módulos, una
 * cuenta por rol y seis meses de actividad hasta ahora (`dev-data.ts`). Se puede
 * repetir: restaura las cuentas y vuelve a armar la actividad relativa a hoy, sin
 * tocar lo que alguien haya creado aparte.
 *
 * Escribe como superusuario (RLS no deja sembrar con los roles de la app) y solo
 * si el proyecto de Compose tiene Mailpit, que no existe en el VPS.
 */
import {
  DEV_ACCOUNTS,
  DEV_PASSWORD,
  MODULE_KEYS,
  UNIT_BASE_FACTOR,
} from '@app/types';
import { nameKey } from '@app/utils';
import { PasswordHasher } from '../src/modules/auth/password';
import {
  buildDevData,
  CUSTOMERS,
  PRODUCTS,
  SERVICES,
  STORES,
  SUPPLIERS,
  supplierRut,
  TIMEZONE,
} from './dev-data';

const COMPOSE = [
  'docker',
  'compose',
  '-f',
  'compose.yaml',
  '-f',
  'compose.dev.yaml',
];

async function compose(args: string[], input = ''): Promise<string> {
  const child = Bun.spawn([...COMPOSE, ...args], {
    stdin: new TextEncoder().encode(input),
    stdout: 'pipe',
    stderr: 'inherit',
  });
  const output = await new Response(child.stdout).text();
  if ((await child.exited) !== 0) process.exit(1);
  return output.trim();
}

if ((await compose(['ps', '-q', 'mailpit'])) === '') {
  process.stderr.write(
    'dev:seed solo corre con la infraestructura local (`bun run infra:up`).\n',
  );
  process.exit(1);
}

const quote = (value: string) => `'${value.replaceAll("'", "''")}'`;
/** Ids fijos, para que repetir el comando no duplique nada. */
const id = (group: number, index: number) =>
  `00000000-0000-7000-8000-${String(group).padStart(6, '0')}${String(index).padStart(6, '0')}`;

const business = quote(id(1, 1));
const store = quote(id(2, 1));
const hash = quote(await new PasswordHasher().hash(DEV_PASSWORD));

const accounts = DEV_ACCOUNTS.map((account, index) => {
  const email = quote(account.email);
  const operator = account.key === 'operator';
  const userId = `(SELECT id FROM users WHERE email = ${email})`;
  const stores =
    account.key === 'owner' || operator ? "'{}'" : `ARRAY[${store}]::uuid[]`;
  return `
    INSERT INTO users (id, email, name, email_verified, email_verified_at, is_platform_admin)
    VALUES (${quote(id(3, index))}, ${email}, ${quote(`${account.label} de prueba`)}, true, now(), ${operator})
    ON CONFLICT (email) DO UPDATE SET active = true, is_platform_admin = EXCLUDED.is_platform_admin;
    INSERT INTO accounts (user_id, account_id, provider_id, password)
    VALUES (${userId}, ${userId}::text, 'credential', ${hash})
    ON CONFLICT (provider_id, account_id) DO UPDATE SET password = EXCLUDED.password;
    ${
      operator
        ? ''
        : `INSERT INTO memberships (business_id, user_id, roles, store_ids)
    VALUES (${business}, ${userId}, ARRAY[${quote(account.key)}], ${stores})
    ON CONFLICT (business_id, user_id)
    DO UPDATE SET roles = EXCLUDED.roles, store_ids = EXCLUDED.store_ids, active = true, deactivated_at = NULL;`
    }`;
});

type Value = string | number | boolean | null;
/** Filas para un `VALUES`. */
const rows = (values: readonly (readonly Value[])[]) =>
  values
    .map(
      (row) =>
        `(${row
          .map((value) =>
            typeof value === 'string' ? quote(value) : String(value),
          )
          .join(', ')})`,
    )
    .join(',\n');
/** La hora local de `dev-data.ts` como instante. */
const instant = (column: string) =>
  `(${column}::timestamp AT TIME ZONE ${quote(TIMEZONE)})`;

const categories = [
  ...new Set([...PRODUCTS, ...SERVICES].map((item) => item.category)),
];
// Los ítems pueden existir con otro id: se buscan por nombre en `seed_items`.
const catalog = `
  INSERT INTO categories (business_id, name, name_key)
  SELECT ${business}, * FROM (VALUES ${rows(categories.map((name) => [name, nameKey(name)]))}) v
  ON CONFLICT DO NOTHING;

  CREATE TEMP TABLE seed_catalog ON COMMIT DROP AS
  SELECT * FROM (VALUES ${rows([
    ...PRODUCTS.map((item, index) => [
      index,
      'product',
      nameKey(item.category),
      item.name,
      nameKey(item.name),
      item.price,
      item.unit,
      item.minStock * UNIT_BASE_FACTOR[item.unit],
      item.cost,
      item.shelfDays !== undefined,
      null,
    ]),
    ...SERVICES.map((item, index) => [
      PRODUCTS.length + index,
      'service',
      nameKey(item.category),
      item.name,
      nameKey(item.name),
      item.price,
      null,
      null,
      null,
      null,
      item.minutes,
    ]),
  ])}) v (n, kind, category_key, name, name_key, price, unit, min_stock, cost, tracks_expiry, minutes);

  INSERT INTO catalog_items (business_id, kind, category_id, name, name_key, price, unit,
    min_stock, cost, tracks_expiry, duration_minutes, buffer_before_minutes,
    buffer_after_minutes, requires_deposit)
  SELECT ${business}, s.kind, c.id, s.name, s.name_key, s.price, s.unit, s.min_stock, s.cost,
    s.tracks_expiry, s.minutes, v.buffer, v.buffer, CASE s.kind WHEN 'service' THEN false END
  FROM seed_catalog s
  JOIN categories c ON c.business_id = ${business} AND c.name_key = s.category_key
  CROSS JOIN LATERAL (SELECT CASE s.kind WHEN 'service' THEN 0 END AS buffer) v
  ON CONFLICT ON CONSTRAINT catalog_items_name_key DO UPDATE
  SET price = EXCLUDED.price, unit = EXCLUDED.unit, min_stock = EXCLUDED.min_stock,
    cost = EXCLUDED.cost, tracks_expiry = EXCLUDED.tracks_expiry, active = true;

  CREATE TEMP TABLE seed_items ON COMMIT DROP AS
  SELECT s.n, i.* FROM seed_catalog s
  JOIN categories c ON c.business_id = ${business} AND c.name_key = s.category_key
  JOIN catalog_items i ON i.business_id = c.business_id AND i.category_id = c.id
    AND i.kind = s.kind AND i.name_key = s.name_key;`;

/** EAN-13 con el prefijo de Chile y un número por producto. */
function barcode(index: number): string {
  const digits = `7809${String(index + 1).padStart(8, '0')}`;
  const sum = [...digits].reduce(
    (total, digit, at) => total + Number(digit) * (at % 2 === 0 ? 1 : 3),
    0,
  );
  return `${digits}${(10 - (sum % 10)) % 10}`;
}
const barcodes = `
  INSERT INTO item_barcodes (business_id, code, item_id)
  SELECT ${business}, v.code, i.id
  FROM (VALUES ${rows(
    // Lo que se vende por peso no trae código.
    PRODUCTS.flatMap((item, index) =>
      item.unit === 'unit' ? [[index, barcode(index)]] : [],
    ),
  )}) v (n, code)
  JOIN seed_items i USING (n)
  ON CONFLICT DO NOTHING;`;

const GROUPS = {
  sale: 5,
  receipt: 6,
  customer: 7,
  supplier: 8,
  movement: 9,
  appointment: 10,
  audit: 11,
  auditItem: 12,
} as const;
const data = buildDevData(new Date());
const storeId = (index: number) => id(2, index + 1);
/** Lo que creó este comando: ningún `uuidv7()` real es tan bajo. */
const seeded = (column: string) =>
  `business_id = ${business} AND ${column} <= '00000000-0000-7000-8000-ffffffffffff'`;

const activity = `
  DELETE FROM sale_lines WHERE ${seeded('sale_id')};
  DELETE FROM sales WHERE ${seeded('id')};
  DELETE FROM stock_receipt_lines WHERE ${seeded('receipt_id')};
  DELETE FROM stock_receipts WHERE ${seeded('id')};
  DELETE FROM customer_account_movements WHERE ${seeded('id')};
  DELETE FROM appointments WHERE ${seeded('id')};

  INSERT INTO customers (id, business_id, name, name_key, phone, credit_limit)
  SELECT v.id::uuid, ${business}, v.name, v.name_key, v.phone, v.credit_limit
  FROM (VALUES ${rows(
    CUSTOMERS.map(({ name, phone, creditLimit }, index) => [
      id(GROUPS.customer, index),
      name,
      nameKey(name),
      phone,
      creditLimit,
    ]),
  )}) v (id, name, name_key, phone, credit_limit)
  ON CONFLICT (id) DO UPDATE SET name_key = EXCLUDED.name_key;

  INSERT INTO suppliers (id, business_id, name, name_key, rut)
  SELECT v.id::uuid, ${business}, v.name, v.name_key, v.rut
  FROM (VALUES ${rows(
    SUPPLIERS.map((supplier, index) => [
      id(GROUPS.supplier, index),
      supplier.name,
      nameKey(supplier.name),
      supplierRut(supplier),
    ]),
  )}) v (id, name, name_key, rut)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO sales (id, business_id, store_id, customer_id, sold_at, status, net, tax, total)
  SELECT v.id::uuid, ${business}, v.store::uuid, v.customer::uuid, ${instant('v.at')},
    v.status, v.net, v.tax, v.total
  FROM (VALUES ${rows(
    data.sales.map((sale, index) => [
      id(GROUPS.sale, index),
      storeId(sale.store),
      sale.customer === null ? null : id(GROUPS.customer, sale.customer),
      sale.at,
      sale.voided ? 'voided' : 'completed',
      sale.net,
      sale.tax,
      sale.total,
    ]),
  )}) v (id, store, customer, at, status, net, tax, total);

  INSERT INTO sale_lines (business_id, sale_id, item_id, name, unit, quantity, unit_price,
    tax_rate, cost, total)
  SELECT ${business}, v.sale::uuid, i.id, i.name, i.unit, v.quantity, i.price, i.tax_rate,
    i.cost, v.total
  FROM (VALUES ${rows(
    data.sales.flatMap((sale, index) =>
      sale.lines.map((line) => [
        id(GROUPS.sale, index),
        line.item,
        line.quantity,
        line.total,
      ]),
    ),
  )}) v (sale, n, quantity, total)
  JOIN seed_items i USING (n);

  INSERT INTO stock_receipts (id, business_id, store_id, supplier_id, document_number,
    confirmed_at, net, tax, total)
  SELECT v.id::uuid, ${business}, v.store::uuid, v.supplier::uuid, v.document,
    ${instant('v.at')}, v.net, v.tax, v.total
  FROM (VALUES ${rows(
    data.receipts.map((receipt, index) => [
      id(GROUPS.receipt, index),
      storeId(receipt.store),
      id(GROUPS.supplier, receipt.supplier),
      receipt.document,
      receipt.at,
      receipt.net,
      receipt.tax,
      receipt.total,
    ]),
  )}) v (id, store, supplier, document, at, net, tax, total);

  INSERT INTO stock_receipt_lines (business_id, receipt_id, item_id, quantity, unit_cost, expires_on)
  SELECT ${business}, v.receipt::uuid, i.id, v.quantity, i.cost, v.expires_on::date
  FROM (VALUES ${rows(
    data.receipts.flatMap((receipt, index) =>
      receipt.lines.map((line) => [
        id(GROUPS.receipt, index),
        line.item,
        line.quantity,
        line.expiresOn,
      ]),
    ),
  )}) v (receipt, n, quantity, expires_on)
  JOIN seed_items i USING (n);

  INSERT INTO stock_levels (business_id, store_id, item_id, quantity)
  SELECT ${business}, v.store::uuid, i.id, v.quantity
  FROM (VALUES ${rows(
    data.stock.flatMap((levels, store) =>
      levels.map((quantity, item) => [storeId(store), item, quantity]),
    ),
  )}) v (store, n, quantity)
  JOIN seed_items i USING (n)
  ON CONFLICT (business_id, store_id, item_id)
  DO UPDATE SET quantity = EXCLUDED.quantity, updated_at = now();

  INSERT INTO customer_account_movements (id, business_id, customer_id, kind, amount, at)
  SELECT v.id::uuid, ${business}, v.customer::uuid, v.kind, v.amount, ${instant('v.at')}
  FROM (VALUES ${rows(
    data.movements.map((movement, index) => [
      id(GROUPS.movement, index),
      id(GROUPS.customer, movement.customer),
      movement.kind,
      movement.amount,
      movement.at,
    ]),
  )}) v (id, customer, kind, amount, at);

  INSERT INTO appointments (id, business_id, store_id, item_id, customer_id, starts_at, ends_at, status)
  SELECT v.id::uuid, ${business}, ${store}, i.id, v.customer::uuid, ${instant('v.at')},
    ${instant('v.at')} + make_interval(mins => i.duration_minutes), v.status
  FROM (VALUES ${rows(
    data.appointments.map((appointment, index) => [
      id(GROUPS.appointment, index),
      appointment.item,
      id(GROUPS.customer, appointment.customer),
      appointment.at,
      appointment.status,
    ]),
  )}) v (id, n, customer, at, status)
  JOIN seed_items i USING (n);`;

const userOf = (key: string) => {
  const account = DEV_ACCOUNTS.find((item) => item.key === key)!;
  return { email: account.email, name: `${account.label} de prueba` };
};
interface AuditSeed {
  readonly daysAgo: number;
  readonly by: string;
  readonly action: string;
  readonly entity: string;
  readonly before?: object;
  readonly after?: object;
  /** El cambio es de la casa matriz. */
  readonly inStore?: boolean;
}
/** De la más antigua a la más reciente. */
const AUDIT: readonly AuditSeed[] = [
  {
    daysAgo: 60,
    by: 'owner',
    action: 'business.updated',
    entity: 'business',
    before: { rut: null },
    after: { rut: '76543210-3' },
  },
  ...MODULE_KEYS.map((module) => ({
    daysAgo: 59,
    by: 'owner',
    action: 'module.enabled',
    entity: 'business_module',
    before: { enabled: false },
    after: { module, enabled: true },
  })),
  {
    daysAgo: 38,
    by: 'owner',
    action: 'store.created',
    entity: 'store',
    after: { name: STORES[1].name, timezone: TIMEZONE, active: true },
  },
  {
    daysAgo: 30,
    by: 'manager',
    action: 'category.created',
    entity: 'category',
    after: { name: 'Confites', active: true },
  },
  {
    daysAgo: 21,
    by: 'manager',
    action: 'catalog_item.price_changed',
    entity: 'catalog_item',
    before: { name: 'Marraqueta', price: 2190 },
    after: { name: 'Marraqueta', price: 2290 },
  },
  {
    daysAgo: 12,
    by: 'owner',
    action: 'invitation.created',
    entity: 'invitation',
    after: { roles: ['cashier'], storeIds: [storeId(0)], status: 'pending' },
  },
  {
    daysAgo: 6,
    by: 'manager',
    action: 'catalog_item.price_changed',
    entity: 'catalog_item',
    before: { name: 'Palta hass', price: 5490, cost: 3300 },
    after: { name: 'Palta hass', price: 5990, cost: 3650 },
  },
  {
    daysAgo: 4,
    by: 'manager',
    action: 'store_price.set',
    entity: 'store_price',
    after: { price: 2590 },
    inStore: true,
  },
  {
    daysAgo: 2,
    by: 'manager',
    action: 'store.updated',
    entity: 'store',
    before: { address: null },
    after: { address: 'Av. Irarrázaval 1234, Ñuñoa' },
    inStore: true,
  },
  {
    daysAgo: 1,
    by: 'cashier',
    action: 'member_pin.locked',
    entity: 'member_pin',
    after: { storeId: storeId(0), locked: true },
    inStore: true,
  },
];
/**
 * Meses de cambios del catálogo, para ver el registro con volumen: reajustes de
 * muchos precios seguidos y, entre ellos, cambios sueltos de cualquier ítem.
 */
const ITEM_CHANGES = Array.from({ length: 90 }, (_, day) => {
  const adjustment = day % 8 === 5;
  return Array.from({ length: adjustment ? 24 : 1 + (day % 5) }, (_, index) => {
    const item = (day * 7 + index * (adjustment ? 1 : 11)) % PRODUCTS.length;
    const { price } = PRODUCTS[item]!;
    const kinds: { action: string; before?: object; after: object }[] = [
      {
        action: 'catalog_item.price_changed',
        before: { price: Math.round(price * 0.095) * 10 },
        after: { price },
      },
      { action: 'store_price.set', after: { price: price + 100 } },
      {
        action: 'catalog_item.updated',
        before: { minStock: 4 },
        after: { minStock: 6 + index },
      },
      {
        action: 'catalog_item.photo_changed',
        before: { hasPhoto: false },
        after: { hasPhoto: true },
      },
      {
        action: 'catalog_item.deactivated',
        before: { active: true },
        after: { active: false },
      },
      {
        action: 'catalog_item.reactivated',
        before: { active: false },
        after: { active: true },
      },
    ];
    return {
      item,
      // Los reajustes van seguidos; el resto, repartido en la jornada.
      minutes: day * 1440 + (adjustment ? index : index * 95),
      by: day % 3 === 0 ? 'owner' : 'manager',
      ...kinds[adjustment ? 0 : (day + index) % kinds.length]!,
    };
  });
}).flat();
// El registro no admite cambios: las entradas quedan con la fecha del primer uso.
const audit = `
  INSERT INTO audit_log (id, business_id, store_id, at, actor_kind, actor_user_id,
    actor_name, action, entity, before, after)
  SELECT v.id::uuid, ${business}, v.store::uuid, now() - make_interval(days => v.days, mins => v.minutes),
    'member', u.id, v.name, v.action, v.entity, v.before::jsonb, v.after::jsonb
  FROM (VALUES ${rows(
    AUDIT.map((entry, index) => {
      const user = userOf(entry.by);
      return [
        id(GROUPS.audit, index),
        entry.inStore ? storeId(0) : null,
        entry.daysAgo,
        (AUDIT.length - index) * 17,
        user.name,
        user.email,
        entry.action,
        entry.entity,
        entry.before ? JSON.stringify(entry.before) : null,
        entry.after ? JSON.stringify(entry.after) : null,
      ];
    }),
  )}) v (id, store, days, minutes, name, email, action, entity, before, after)
  JOIN users u ON u.email = v.email
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO audit_log (id, business_id, store_id, at, actor_kind, actor_user_id,
    actor_name, action, entity, entity_id, before, after)
  SELECT v.id::uuid, ${business}, v.store::uuid, now() - make_interval(mins => v.minutes),
    'member', u.id, v.name, v.action, split_part(v.action, '.', 1), i.id, v.before::jsonb, v.after::jsonb
  FROM (VALUES ${rows(
    ITEM_CHANGES.map((change, index) => {
      const user = userOf(change.by);
      return [
        id(GROUPS.auditItem, index),
        change.action === 'store_price.set' ? storeId(0) : null,
        change.minutes + 20,
        user.name,
        user.email,
        change.action,
        change.item,
        change.before ? JSON.stringify(change.before) : null,
        JSON.stringify(change.after),
      ];
    }),
  )}) v (id, store, minutes, name, email, action, n, before, after)
  JOIN users u ON u.email = v.email
  JOIN seed_items i USING (n)
  ON CONFLICT (id) DO NOTHING;`;

const sql = `
  BEGIN;
  INSERT INTO businesses (id, name) VALUES (${business}, 'Negocio de prueba')
  ON CONFLICT (id) DO UPDATE SET status = 'active';
  INSERT INTO stores (id, business_id, name, name_key)
  VALUES ${rows(
    STORES.map(({ name }, index) => [
      storeId(index),
      id(1, 1),
      name,
      nameKey(name),
    ]),
  )}
  ON CONFLICT DO NOTHING;
  ${MODULE_KEYS.map(
    (module) => `INSERT INTO business_modules (business_id, module, enabled)
  VALUES (${business}, ${quote(module)}, true)
  ON CONFLICT (business_id, module) DO UPDATE SET enabled = true;`,
  ).join('\n')}
  ${accounts.join('')}
  ${catalog}
  ${barcodes}
  ${activity}
  ${audit}
  COMMIT;
`;

await compose(
  [
    'exec',
    '-T',
    'postgres',
    'sh',
    '-c',
    'psql -q -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"',
  ],
  sql,
);
process.stdout.write(
  `Listo: ${DEV_ACCOUNTS.length} cuentas de desarrollo y el negocio de prueba, con ${data.sales.length} ventas y ${data.receipts.length} compras hasta ahora.\n`,
);
