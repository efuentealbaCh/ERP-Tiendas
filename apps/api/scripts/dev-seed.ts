/**
 * `bun run dev:seed`: un negocio de prueba con un local, los tres módulos, algo
 * de catálogo y una cuenta por rol. Se puede repetir: restaura las cuentas.
 *
 * Escribe como superusuario (RLS no deja sembrar con los roles de la app) y solo
 * si el proyecto de Compose tiene Mailpit, que no existe en el VPS.
 */
import { DEV_ACCOUNTS, DEV_PASSWORD, MODULE_KEYS } from '@app/types';
import { nameKey } from '@app/utils';
import { PasswordHasher } from '../src/modules/auth/password';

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

const CATALOG = {
  Bebidas: [
    { name: 'Agua mineral 1,6 L', price: 990 },
    { name: 'Jugo de naranja 1 L', price: 1490 },
  ],
  Abarrotes: [
    { name: 'Arroz grado 1, 1 kg', price: 1590 },
    { name: 'Azúcar granulada 1 kg', price: 1390 },
    { name: 'Café instantáneo 170 g', price: 4990 },
  ],
  Peluquería: [{ name: 'Corte de pelo', price: 9000, minutes: 45 }],
};

const catalog = Object.entries(CATALOG).map(([category, items], c) => {
  const categoryId = quote(id(4, c));
  return `
    INSERT INTO categories (id, business_id, name, name_key)
    VALUES (${categoryId}, ${business}, ${quote(category)}, ${quote(nameKey(category))})
    ON CONFLICT DO NOTHING;
    ${items
      .map((item) => {
        const service = 'minutes' in item;
        return `
    INSERT INTO catalog_items (business_id, kind, category_id, name, name_key, price,
      unit, min_stock, tracks_expiry, duration_minutes, buffer_before_minutes,
      buffer_after_minutes, requires_deposit)
    VALUES (${business}, ${quote(service ? 'service' : 'product')}, ${categoryId},
      ${quote(item.name)}, ${quote(nameKey(item.name))}, ${item.price},
      ${service ? `NULL, NULL, NULL, ${item.minutes}, 0, 0, false` : "'unit', 0, false, NULL, NULL, NULL, NULL"})
    ON CONFLICT DO NOTHING;`;
      })
      .join('')}`;
});

const sql = `
  BEGIN;
  INSERT INTO businesses (id, name) VALUES (${business}, 'Negocio de prueba')
  ON CONFLICT (id) DO UPDATE SET status = 'active';
  INSERT INTO stores (id, business_id, name, name_key)
  VALUES (${store}, ${business}, 'Casa matriz', ${quote(nameKey('Casa matriz'))})
  ON CONFLICT DO NOTHING;
  ${MODULE_KEYS.map(
    (module) => `INSERT INTO business_modules (business_id, module, enabled)
  VALUES (${business}, ${quote(module)}, true)
  ON CONFLICT (business_id, module) DO UPDATE SET enabled = true;`,
  ).join('\n')}
  ${accounts.join('')}
  ${catalog.join('')}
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
  `Listo: ${DEV_ACCOUNTS.length} cuentas de desarrollo y el negocio de prueba.\n`,
);
