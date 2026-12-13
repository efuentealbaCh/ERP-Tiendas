import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { Client } from 'pg';
import type { Logger } from '../logger/logger';
import { findTablesWithoutRls } from './rls-guard';

export const MIGRATIONS_DIRECTORY = path.join(
  import.meta.dirname,
  'migrations',
);

const MIGRATION_NAME = /^(\d{4})_[a-z0-9]+(?:_[a-z0-9]+)*\.sql$/;
const REQUIRED_ROLE = 'erp_owner';

/**
 * El registro de migraciones vive en un esquema propio, donde nadie más tiene
 * permisos, ni siquiera `USAGE`: ningún `GRANT` de una migración en `public`
 * puede alcanzarlo por error.
 */
const BOOKKEEPING_SCHEMA = 'erp_migrations';
const BOOKKEEPING_TABLE = `${BOOKKEEPING_SCHEMA}.applied_migrations`;

export class MigrationError extends Error {
  override readonly name = 'MigrationError';
}

export interface Migration {
  readonly name: string;
  readonly sql: string;
  /** SHA-256 del contenido con fines de línea normalizados. */
  readonly checksum: string;
}

export type AppliedMigration = Pick<Migration, 'name' | 'checksum'>;

/** Orden por unidades de código: no depende del idioma del equipo. */
function byName(a: { name: string }, b: { name: string }): number {
  return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
}

/**
 * Lee los `.sql` de un directorio, ordenados por nombre.
 *
 * @throws {MigrationError} Si un nombre no es `NNNN_nombre.sql` o se repite un número.
 */
export async function readMigrations(directory: string): Promise<Migration[]> {
  const names = (await readdir(directory))
    .filter((name) => name.toLowerCase().endsWith('.sql'))
    .sort();
  const numbers = new Set<string>();
  const migrations: Migration[] = [];

  for (const name of names) {
    const number = MIGRATION_NAME.exec(name)?.[1];
    if (!number) {
      throw new MigrationError(
        `Invalid migration name "${name}"; expected NNNN_snake_case.sql`,
      );
    }
    if (numbers.has(number)) {
      throw new MigrationError(`Migration number ${number} is repeated`);
    }
    numbers.add(number);

    const sql = (await readFile(path.join(directory, name), 'utf8')).replace(
      /\r\n/g,
      '\n',
    );
    migrations.push({
      name,
      sql,
      checksum: createHash('sha256').update(sql).digest('hex'),
    });
  }
  return migrations;
}

/**
 * Decide qué falta aplicar y hace cumplir que las migraciones solo se agregan.
 *
 * La base puede ir **adelante** de los archivos (al volver a desplegar una
 * versión anterior): las aplicadas posteriores al último archivo se aceptan.
 *
 * @returns Las pendientes en orden, y las aplicadas que esta versión no conoce.
 * @throws {MigrationError} Si una aplicada cambió o desapareció, o si una nueva
 * queda antes de la última aplicada.
 */
export function planMigrations(
  files: readonly Migration[],
  applied: readonly AppliedMigration[],
): { pending: Migration[]; unknown: string[] } {
  const sorted = [...files].sort(byName);
  const history = [...applied].sort(byName);
  const known = new Map(sorted.map((file) => [file.name, file]));
  const lastFile = sorted.at(-1)?.name ?? '';
  const unknown: string[] = [];

  for (const record of history) {
    const file = known.get(record.name);
    if (!file) {
      if (record.name < lastFile) {
        throw new MigrationError(
          `Applied migration "${record.name}" is missing; migrations are append-only`,
        );
      }
      unknown.push(record.name);
    } else if (file.checksum !== record.checksum) {
      throw new MigrationError(
        `Applied migration "${record.name}" was modified; add a new one instead`,
      );
    }
  }

  const done = new Set(history.map((record) => record.name));
  const lastApplied = history.at(-1)?.name ?? '';
  const pending = sorted.filter((file) => !done.has(file.name));
  const outOfOrder = pending.find((file) => file.name < lastApplied);
  if (outOfOrder) {
    throw new MigrationError(
      `Migration "${outOfOrder.name}" is older than the applied "${lastApplied}"; give it a higher number`,
    );
  }
  return { pending, unknown };
}

export interface RunMigrationsOptions {
  readonly connectionString: string;
  readonly logger: Logger;
  readonly directory?: string;
  /** Espera máxima por otro proceso que esté migrando. */
  readonly runnerWaitMs?: number;
  /** Espera máxima por un bloqueo de tabla dentro de una migración. */
  readonly tableLockWaitMs?: number;
}

/**
 * Aplica las migraciones pendientes como `erp_owner`, cada una en su propia
 * transacción junto con su registro. Un bloqueo de sesión permite ejecutarla en
 * varios procesos a la vez: pasan de a uno y cada migración se aplica una vez.
 * Si una falla, se deshace entera y las anteriores quedan aplicadas. Antes de
 * cada `COMMIT` comprueba que ninguna tabla de un negocio quede sin seguridad
 * por filas activada, forzada y con política; si no, la deshace.
 *
 * @returns Los nombres aplicados en esta ejecución.
 * @throws {MigrationError} Si el rol no es `erp_owner`, si se rompe la regla de
 * solo agregar o si falla una migración.
 */
export async function runMigrations({
  connectionString,
  logger,
  directory = MIGRATIONS_DIRECTORY,
  runnerWaitMs = 300_000,
  tableLockWaitMs = 30_000,
}: RunMigrationsOptions): Promise<string[]> {
  const files = await readMigrations(directory);
  const client = new Client({
    connectionString,
    application_name: 'erp-migrate',
    connectionTimeoutMillis: 10_000,
  });
  // Si la conexión se cae, la consulta en curso falla; este manejador evita que
  // el evento derribe el proceso antes de informar.
  client.on('error', (err) => {
    logger.error({ err }, 'Migration connection lost');
  });

  await client.connect();
  try {
    await assertOwnerRole(client);
    await setLockTimeout(client, runnerWaitMs);
    // Se libera al cerrar la conexión, también si el proceso muere.
    await client.query(
      "SELECT pg_advisory_lock(hashtext('erp-tiendas:migrations'))",
    );
    await setLockTimeout(client, tableLockWaitMs);
    await ensureBookkeeping(client);

    const { rows } = await client.query<AppliedMigration>(
      `SELECT name, checksum FROM ${BOOKKEEPING_TABLE}`,
    );
    const { pending, unknown } = planMigrations(files, rows);
    if (unknown.length > 0) {
      logger.warn(
        { migrations: unknown },
        'The database has migrations that this version does not know',
      );
    }
    for (const migration of pending) {
      await applyMigration(client, migration);
      logger.info({ migration: migration.name }, 'Migration applied');
    }
    return pending.map((migration) => migration.name);
  } finally {
    await client.end();
  }
}

/** Con otro rol, las tablas tendrían otro dueño y no los permisos esperados. */
async function assertOwnerRole(client: Client): Promise<void> {
  const { rows } = await client.query<{ role: string }>(
    'SELECT current_user AS role',
  );
  const role = rows[0]?.role;
  if (role !== REQUIRED_ROLE) {
    throw new MigrationError(
      `Migrations must run as ${REQUIRED_ROLE}, not as ${role}`,
    );
  }
}

async function setLockTimeout(client: Client, ms: number): Promise<void> {
  await client.query("SELECT set_config('lock_timeout', $1, false)", [
    String(ms),
  ]);
}

async function ensureBookkeeping(client: Client): Promise<void> {
  // Varias sentencias sin parámetros forman una sola transacción implícita.
  await client.query(`
    CREATE SCHEMA IF NOT EXISTS ${BOOKKEEPING_SCHEMA};
    REVOKE ALL ON SCHEMA ${BOOKKEEPING_SCHEMA} FROM PUBLIC;
    CREATE TABLE IF NOT EXISTS ${BOOKKEEPING_TABLE} (
      name       text PRIMARY KEY,
      checksum   text NOT NULL,
      applied_at timestamptz NOT NULL DEFAULT now()
    );
  `);
}

async function currentTransactionId(client: Client): Promise<string> {
  const { rows } = await client.query<{ id: string }>(
    'SELECT pg_current_xact_id()::text AS id',
  );
  return rows[0]!.id;
}

async function applyMigration(
  client: Client,
  migration: Migration,
): Promise<void> {
  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL search_path TO public');
    const transaction = await currentTransactionId(client);
    await client.query(migration.sql);
    // Un COMMIT o ROLLBACK dentro del archivo rompe la atomicidad.
    if ((await currentTransactionId(client)) !== transaction) {
      throw new MigrationError(
        'it ends the transaction; remove BEGIN, COMMIT and ROLLBACK (part of it may have been saved)',
      );
    }
    // Red para los rellenos que quitan FORCE y deben volver a ponerlo, y para
    // tablas nuevas sin su política: nada de eso llega a confirmarse.
    const openTables = await findTablesWithoutRls(client);
    if (openTables.length > 0) {
      throw new MigrationError(
        `it leaves tables without row-level security: ${openTables.join('; ')}`,
      );
    }
    await client.query(
      `INSERT INTO ${BOOKKEEPING_TABLE} (name, checksum) VALUES ($1, $2)`,
      [migration.name, migration.checksum],
    );
    await client.query('COMMIT');
  } catch (error) {
    // Si la conexión murió, PostgreSQL ya deshizo la transacción: el error que
    // importa es el original.
    await client.query('ROLLBACK').catch(() => undefined);
    const { message, code } = error as { message: string; code?: string };
    throw new MigrationError(
      `Migration "${migration.name}" failed: ${message}${code ? ` (SQLSTATE ${code})` : ''}`,
      { cause: error },
    );
  }
}
