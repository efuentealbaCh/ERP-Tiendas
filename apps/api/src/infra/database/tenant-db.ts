/**
 * Contextos de base de datos. Toda consulta de la aplicación corre dentro de una
 * transacción abierta por una de estas clases, que fija (o no) el contexto que
 * leen las políticas de seguridad por filas:
 *
 * - `TenantDb.run`: `app.business_id`. Las tablas de un negocio solo muestran sus filas.
 * - `TenantDb.runAsUser`: solo `app.user_id`, para leer las membresías propias
 *   antes de elegir negocio.
 * - `TenantDb.runGlobal`: sin contexto, para tablas globales (`users`, `sessions`).
 *   Las tablas de un negocio devuelven 0 filas.
 * - `PlatformDb.run`: pool de `erp_platform`, sin contexto; sus políticas son propias.
 *
 * Nunca se fijan negocio y persona a la vez: la lectura por persona solo existe
 * sin negocio. El valor es local a la transacción (`set_config(…, true)`); al
 * terminar, la conexión vuelve al pool con la variable en `''`, por eso las
 * políticas usan `nullif(…, '')`.
 */
import { DrizzleQueryError } from 'drizzle-orm/errors';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Cause, Effect, Exit } from 'effect';
import { DatabaseError, unwrapDrizzleError } from './errors';
import type { PoolClient, QueryResultRow } from 'pg';
import * as schema from './schema';

export type DrizzleDb = NodePgDatabase<typeof schema>;

/** Lo único que se usa del pool; facilita las pruebas sin PostgreSQL. */
export interface ConnectionSource {
  connect(): Promise<PoolClient>;
}

/** Transacción abierta. Deja de servir cuando la función termina. */
export interface Tx {
  readonly db: DrizzleDb;
  query<R extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: readonly unknown[],
  ): Promise<{ rows: R[]; rowCount: number }>;
}

/** Un id de negocio o persona que no es un UUID: nunca llega a la base. */
export class InvalidContextIdError extends Error {
  override readonly name = 'InvalidContextIdError';
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type ContextSetting = readonly [
  name: 'app.business_id' | 'app.user_id',
  value: string,
];

/**
 * Comprueba el id antes de conectar: un texto inválido haría fallar la
 * conversión a `uuid` dentro de cada política.
 *
 * @throws {InvalidContextIdError} Si no es un UUID. El mensaje no repite el valor.
 */
function contextId(kind: 'business' | 'user', id: string): string {
  if (!UUID.test(id)) {
    throw new InvalidContextIdError(`The ${kind} id is not a UUID`);
  }
  return id;
}

/**
 * Abre una transacción, fija el contexto y ejecuta `work`. Si algo falla hace
 * `ROLLBACK`; si el `ROLLBACK` también falla, la conexión se descarta en vez de
 * volver al pool con una transacción a medias.
 */
async function inTransaction<T>(
  pool: ConnectionSource,
  setting: ContextSetting | null,
  work: (tx: Tx) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  let open = true;
  let broken: Error | undefined;
  const tx: Tx = {
    db: drizzle(client, { schema }),
    async query<R extends QueryResultRow>(
      text: string,
      params?: readonly unknown[],
    ) {
      if (!open) throw new Error('The transaction already ended');
      const result = await client.query<R>(text, params as unknown[]);
      return { rows: result.rows, rowCount: result.rowCount ?? 0 };
    },
  };

  try {
    await client.query('BEGIN');
    if (setting) {
      await client.query('SELECT set_config($1, $2, true)', [...setting]);
    }
    const result = await work(tx);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackError) {
      broken =
        rollbackError instanceof Error
          ? rollbackError
          : new Error('ROLLBACK failed');
    }
    throw unwrapDrizzleError(error);
  } finally {
    open = false;
    client.release(broken);
  }
}

class WorkFailure<E> {
  constructor(readonly cause: Cause.Cause<E>) {}
}

/** Una consulta fallida no sale con sus parámetros, ni como error ni defecto. */
function safeFailure(error: unknown): unknown {
  return error instanceof DrizzleQueryError
    ? new DatabaseError({ cause: unwrapDrizzleError(error) })
    : error;
}

function safeCause<E>(cause: Cause.Cause<E>): Cause.Cause<E | DatabaseError> {
  return Cause.fromReasons(
    cause.reasons.map((reason) => {
      if (Cause.isFailReason(reason)) {
        return Cause.makeFailReason(
          safeFailure(reason.error) as E | DatabaseError,
        );
      }
      if (Cause.isDieReason(reason)) {
        return Cause.makeDieReason(safeFailure(reason.defect));
      }
      return reason;
    }),
  );
}

function transactionEffect<A, E>(
  run: (work: (tx: Tx) => Promise<A>) => Promise<A>,
  work: (tx: Tx) => Effect.Effect<A, E>,
): Effect.Effect<A, E | InvalidContextIdError | DatabaseError> {
  return Effect.uninterruptible(
    Effect.tryPromise({
      try: () =>
        run(async (tx) => {
          const result = await Effect.runPromiseExit(work(tx));
          if (Exit.isFailure(result)) throw new WorkFailure(result.cause);
          return result.value;
        }),
      catch: (error) => error,
    }).pipe(
      Effect.catch(
        (
          error,
        ): Effect.Effect<never, E | InvalidContextIdError | DatabaseError> => {
          if (error instanceof WorkFailure) {
            return Effect.failCause(safeCause(error.cause as Cause.Cause<E>));
          }
          return Effect.fail(
            error instanceof InvalidContextIdError
              ? error
              : new DatabaseError({ cause: unwrapDrizzleError(error) }),
          );
        },
      ),
    ),
  );
}

/** Pool de `erp_app`: el que usan la api y los workers. */
export class TenantDb {
  constructor(private readonly pool: ConnectionSource) {}

  runEffect<A, E>(
    businessId: string,
    work: (tx: Tx) => Effect.Effect<A, E>,
  ): Effect.Effect<A, E | InvalidContextIdError | DatabaseError> {
    return transactionEffect(
      (callback) => this.run(businessId, callback),
      work,
    );
  }

  runAsUserEffect<A, E>(
    userId: string,
    work: (tx: Tx) => Effect.Effect<A, E>,
  ): Effect.Effect<A, E | InvalidContextIdError | DatabaseError> {
    return transactionEffect(
      (callback) => this.runAsUser(userId, callback),
      work,
    );
  }

  runGlobalEffect<A, E>(
    work: (tx: Tx) => Effect.Effect<A, E>,
  ): Effect.Effect<A, E | InvalidContextIdError | DatabaseError> {
    return transactionEffect((callback) => this.runGlobal(callback), work);
  }

  /**
   * Transacción en el contexto de un negocio. `businessId` debe salir de la
   * membresía verificada, nunca del cliente tal cual.
   *
   * @throws {InvalidContextIdError} Si `businessId` no es un UUID.
   */
  async run<T>(businessId: string, work: (tx: Tx) => Promise<T>): Promise<T> {
    const setting = [
      'app.business_id',
      contextId('business', businessId),
    ] as const;
    return inTransaction(this.pool, setting, work);
  }

  /**
   * Transacción en el contexto de una persona, sin negocio: solo para listar
   * sus membresías y esos negocios.
   *
   * @throws {InvalidContextIdError} Si `userId` no es un UUID.
   */
  async runAsUser<T>(userId: string, work: (tx: Tx) => Promise<T>): Promise<T> {
    const setting = ['app.user_id', contextId('user', userId)] as const;
    return inTransaction(this.pool, setting, work);
  }

  /** Transacción sin contexto: tablas globales. Las de un negocio dan 0 filas. */
  async runGlobal<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
    return inTransaction(this.pool, null, work);
  }
}

/** Pool de `erp_platform`: solo el módulo del operador y sus comandos. */
export class PlatformDb {
  constructor(private readonly pool: ConnectionSource) {}

  runEffect<A, E>(
    work: (tx: Tx) => Effect.Effect<A, E>,
  ): Effect.Effect<A, E | InvalidContextIdError | DatabaseError> {
    return transactionEffect((callback) => this.run(callback), work);
  }

  async run<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
    return inTransaction(this.pool, null, work);
  }
}
