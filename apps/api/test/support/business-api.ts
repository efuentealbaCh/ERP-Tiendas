import { drizzle } from 'drizzle-orm/node-postgres';
import * as schema from '../../src/infra/database/schema';
/**
 * La api completa contra PostgreSQL y Valkey reales, para probar las rutas de
 * un negocio. Los datos de partida los escribe el administrador; lo demás pasa
 * por HTTP, como en el navegador.
 */
import { EMAIL_QUEUE, type EmailJobName } from '@app/types';
import { nameKey } from '@app/utils';
import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import { Client } from 'pg';
import { createApi, type Api } from '../../src/app';
import { runMigrations } from '../../src/infra/database/migrator';
import type { Tx } from '../../src/infra/database/tenant-db';
import { PasswordHasher } from '../../src/modules/auth/password';
import { captureLogger } from './capture-logger';
import { UNREACHABLE_MEDIA_ENV } from './media-env';
import type { MediaStorageEnv } from '../../src/infra/storage/media-storage';
import {
  startPostgres,
  startValkey,
  type TestPostgres,
  type TestValkey,
} from './containers';
import { waitFor } from './wait-for';

export const APP_URL = 'https://erp.test';
export const JWT_SECRET = 'integration-secret-of-at-least-32-characters';
/** La clave de todas las cuentas que crea `createUser`. */
export const PASSWORD = 'una frase larga y privada';

/** Un UUID con forma válida que no es de nada. */
export const NO_SUCH_ID = '0193f1a2-0000-7000-8000-0000000000ff';

export interface Reply {
  status: number;
  /** El JSON de la respuesta, o `null` si no trae cuerpo. */
  body: any; // eslint-disable-line @typescript-eslint/no-explicit-any
}

/** Un trabajo de la cola `email`, tal como lo encoló la api. */
export interface QueuedEmail {
  id: string;
  name: EmailJobName;
  data: any; // eslint-disable-line @typescript-eslint/no-explicit-any
  opts: Record<string, unknown>;
}

/** El token que viaja en el fragmento de un enlace enviado por correo. */
export function tokenOf(email: QueuedEmail): string {
  return new URL(email.data.link as string).hash.replace('#token=', '');
}

export interface TestUser {
  id: string;
  email: string;
  name: string;
}

export interface TestMember extends TestUser {
  membershipId: string;
}

/** Un negocio con dueño y un local. Todos usan los mismos nombres. */
export interface TestBusiness {
  id: string;
  owner: TestMember;
  storeId: string;
}

export type Browser = Awaited<ReturnType<BusinessApi['signIn']>>;

export class BusinessApi {
  private counter = 0;
  /** Una sesión por persona: ingresar de nuevo chocaría con el límite. */
  private readonly sessions = new Map<string, Promise<string>>();
  private queue: Queue | undefined;
  private queueConnection: Redis | undefined;

  private constructor(
    readonly postgres: TestPostgres,
    readonly valkey: TestValkey,
    /** Administrador: se salta la seguridad por filas. */
    readonly admin: Client,
    private readonly api: Api,
    readonly base: string,
    readonly log: ReturnType<typeof captureLogger>,
    private readonly passwordHash: string,
  ) {}

  /** @param media Un Garage real; sin él, las rutas que suben fotos dan 503. */
  static async start(
    media: MediaStorageEnv = UNREACHABLE_MEDIA_ENV,
  ): Promise<BusinessApi> {
    const [postgres, valkey] = await Promise.all([
      startPostgres(),
      startValkey(),
    ]);
    await runMigrations({
      connectionString: postgres.url('erp_owner'),
      logger: captureLogger().logger,
    });
    const admin = new Client({ connectionString: postgres.url('postgres') });
    await admin.connect();
    const log = captureLogger();
    const api = await createApi({
      env: {
        DATABASE_URL: postgres.url('erp_app'),
        DATABASE_URL_PLATFORM: postgres.url('erp_platform'),
        VALKEY_URL: valkey.url(),
        APP_URL,
        NODE_ENV: 'test',
        BETTER_AUTH_SECRET: JWT_SECRET,
        ...media,
      },
      logger: log.logger,
    });
    const { port } = await api.listen(0, '127.0.0.1');
    const base = `http://127.0.0.1:${port}/api`;
    const started = new BusinessApi(
      postgres,
      valkey,
      admin,
      api,
      base,
      log,
      await new PasswordHasher().hash(PASSWORD),
    );
    // La api acepta solicitudes antes de que Valkey conecte.
    await waitFor('the api to be healthy', async () => {
      const response = await fetch(`${base}/health`, {
        headers: { 'x-forwarded-for': started.newIp() },
      });
      return response.status === 200 ? true : undefined;
    });
    return started;
  }

  /** Los correos encolados para esa dirección, del más antiguo al más nuevo. */
  async emailsTo(address: string): Promise<QueuedEmail[]> {
    if (!this.queue) {
      this.queueConnection = new Redis(this.valkey.url(), {
        maxRetriesPerRequest: null,
      });
      this.queue = new Queue(EMAIL_QUEUE, { connection: this.queueConnection });
    }
    const jobs = await this.queue.getJobs(
      ['waiting', 'delayed', 'prioritized', 'active', 'completed', 'failed'],
      0,
      -1,
      true,
    );
    return jobs
      .filter((job) => (job.data as { to: string }).to === address)
      .sort((a, b) => a.timestamp - b.timestamp)
      .map((job) => ({
        id: job.id!,
        name: job.name as EmailJobName,
        data: job.data,
        opts: { ...job.opts },
      }));
  }

  /** El último correo para esa dirección. */
  async lastEmailTo(address: string): Promise<QueuedEmail> {
    const last = (await this.emailsTo(address)).at(-1);
    if (!last) throw new Error('No email was queued for that address');
    return last;
  }

  /** Un operador de la plataforma, con su clave. */
  async createOperator(name = 'Operadora'): Promise<TestUser> {
    const user = await this.createUser(name);
    await this.sql('UPDATE users SET is_platform_admin = true WHERE id = $1', [
      user.id,
    ]);
    return user;
  }

  /** Alguien sin sesión, con su propia IP: para las rutas públicas. */
  visitor() {
    const ip = this.newIp();
    return async (
      path: string,
      body?: unknown,
    ): Promise<Reply & { cookies: string[] }> => {
      const response = await fetch(`${this.base}${path}`, {
        method: 'POST',
        headers: {
          origin: APP_URL,
          'x-forwarded-for': ip,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
      });
      const text = await response.text();
      return {
        status: response.status,
        body: text ? JSON.parse(text) : null,
        cookies: response.headers.getSetCookie(),
      };
    };
  }

  async stop(): Promise<void> {
    await this.queue?.close();
    this.queueConnection?.disconnect();
    await this.api.close();
    await this.admin.end();
    await Promise.all([
      this.postgres.container.stop(),
      this.valkey.container.stop(),
    ]);
  }

  async sql<R extends object = Record<string, unknown>>(
    text: string,
    params: unknown[] = [],
  ): Promise<R[]> {
    return (await this.admin.query(text, params)).rows as R[];
  }

  /**
   * Una transacción del administrador, sin RLS: para probar que cada consulta
   * filtra además por `business_id`.
   */
  unguardedTx(): Tx {
    return {
      db: drizzle(this.admin, { schema }),
      query: async <R extends object>(
        text: string,
        params?: readonly unknown[],
      ) => {
        const result = await this.admin.query(text, params as unknown[]);
        return {
          rows: result.rows as R[],
          rowCount: result.rowCount ?? 0,
        };
      },
    };
  }

  private unique(): number {
    return (this.counter += 1);
  }

  /** Cada cliente usa su propia IP, así los límites no se cruzan. */
  newIp(): string {
    const n = this.unique();
    return `10.${(n >> 16) & 255}.${(n >> 8) & 255}.${n & 255}`;
  }

  async createUser(name = 'Persona de Prueba'): Promise<TestUser> {
    const email = `persona${this.unique()}@ejemplo.cl`;
    const [row] = await this.sql<{ id: string }>(
      `INSERT INTO users (email, name, email_verified, email_verified_at, password_changed_at)
       VALUES ($1, $2, true, now(), now()) RETURNING id`,
      [email, name],
    );
    const id = row!.id;
    await this.sql(
      `INSERT INTO accounts (user_id, account_id, provider_id, password)
       VALUES ($1, $2, 'credential', $3)`,
      [id, id, this.passwordHash],
    );
    return { id, email, name };
  }

  async createMember(
    businessId: string,
    roles: string[],
    storeIds: string[] = [],
    name?: string,
  ): Promise<TestMember> {
    const user = await this.createUser(name);
    const [row] = await this.sql<{ id: string }>(
      `INSERT INTO memberships (business_id, user_id, roles, store_ids)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [businessId, user.id, roles, storeIds],
    );
    return { ...user, membershipId: row!.id };
  }

  async createStore(
    businessId: string,
    name: string,
    active = true,
  ): Promise<string> {
    const [row] = await this.sql<{ id: string }>(
      `INSERT INTO stores (business_id, name, name_key, active)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [businessId, name, nameKey(name), active],
    );
    return row!.id;
  }

  async createBusiness(name = 'Almacén'): Promise<TestBusiness> {
    const [row] = await this.sql<{ id: string }>(
      'INSERT INTO businesses (name) VALUES ($1) RETURNING id',
      [name],
    );
    const id = row!.id;
    return {
      id,
      owner: await this.createMember(id, ['owner'], [], 'Dueña'),
      storeId: await this.createStore(id, 'Casa Matriz'),
    };
  }

  /** Todo lo de un negocio, saltándose RLS: para comprobar que nada cambió. */
  async snapshot(businessId: string) {
    const of = (table: string, column = 'business_id') =>
      this.sql(
        `SELECT * FROM ${table} t WHERE ${column} = $1 ORDER BY t::text`,
        [businessId],
      );
    return {
      business: await of('businesses', 'id'),
      stores: await of('stores'),
      modules: await of('business_modules'),
      memberships: await of('memberships'),
      pins: await of('member_pins'),
      invitations: await of('invitations'),
      audit: await of('audit_log'),
      categories: await of('categories'),
      items: await of('catalog_items'),
      barcodes: await of('item_barcodes'),
      storePrices: await of('store_prices'),
      priceHistory: await of('price_history'),
    };
  }

  /** Las entradas de auditoría de un negocio, en orden de escritura. */
  auditOf(businessId: string) {
    return this.sql(
      `SELECT store_id, acting_store_id, actor_kind, actor_user_id, actor_name, action, entity,
              entity_id, before, after, reason, request_id
       FROM audit_log WHERE business_id = $1 ORDER BY at, id`,
      [businessId],
    );
  }

  /** El PIN ya fijado de un miembro en un local. */
  async createPin(
    businessId: string,
    storeId: string,
    membershipId: string,
    pin: string,
  ): Promise<void> {
    await this.sql(
      `INSERT INTO member_pins (business_id, store_id, membership_id, pin_hash)
       VALUES ($1, $2, $3, $4)`,
      [businessId, storeId, membershipId, await new PasswordHasher().hash(pin)],
    );
  }

  /** Un cajero entró con su PIN en la sesión de esa persona. */
  async setActingCashier(
    userId: string,
    businessId: string,
    storeId: string,
    membershipId: string,
  ): Promise<void> {
    await this.sql(
      `UPDATE sessions SET acting_business_id = $2, acting_store_id = $3,
         acting_membership_id = $4, acting_since = now() WHERE user_id = $1`,
      [userId, businessId, storeId, membershipId],
    );
  }

  private async accessCookie(user: TestUser, ip: string): Promise<string> {
    const login = await fetch(`${this.base}/auth/sign-in/email`, {
      method: 'POST',
      headers: {
        origin: APP_URL,
        'content-type': 'application/json',
        'x-forwarded-for': ip,
      },
      body: JSON.stringify({ email: user.email, password: PASSWORD }),
    });
    if (login.status !== 200) {
      const body = await login.text();
      throw new Error(`Sign-in failed with ${login.status}: ${body}`);
    }
    const cookie = login.headers
      .getSetCookie()
      .map((header) => header.split(';', 1)[0]!)
      .find((pair) => pair.includes('better-auth.session_token='));
    if (!cookie) {
      throw new Error('Sign-in did not set a Better Auth session cookie');
    }
    return cookie;
  }

  /** La cabecera `Cookie` de su sesión, para armar solicitudes a mano. */
  cookieOf(user: TestUser, ip = this.newIp()): Promise<string> {
    let session = this.sessions.get(user.id);
    if (!session) {
      session = this.accessCookie(user, ip);
      this.sessions.set(user.id, session);
    }
    return session;
  }

  /**
   * Ingresa y devuelve un cliente que envía su cookie y su `Origin`. Un cuerpo
   * `Blob` viaja tal cual, con su tipo; cualquier otro, como JSON.
   */
  async signIn(user: TestUser, base = this.base) {
    const ip = this.newIp();
    const cookie = await this.cookieOf(user, ip);

    const request = async (
      method: string,
      path: string,
      body?: unknown,
    ): Promise<Reply & { headers: Headers }> => {
      const response = await fetch(`${base}${path}`, {
        method,
        headers: {
          cookie,
          'x-forwarded-for': ip,
          ...(method === 'GET' ? {} : { origin: APP_URL }),
          ...(body === undefined || body instanceof Blob
            ? {}
            : { 'content-type': 'application/json' }),
        },
        body:
          body === undefined || body instanceof Blob
            ? body
            : JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
      });
      const text = await response.text();
      return {
        status: response.status,
        body: text ? JSON.parse(text) : null,
        headers: response.headers,
      };
    };

    return {
      request,
      get: (path: string) => request('GET', path),
      post: (path: string, body: unknown) => request('POST', path, body),
      put: (path: string, body: unknown) => request('PUT', path, body),
      patch: (path: string, body: unknown) => request('PATCH', path, body),
      delete: (path: string) => request('DELETE', path),
    };
  }

  /**
   * Lanza las solicitudes mientras el administrador tiene abierta una
   * transacción que bloquea lo que indique `hold`; cuando todas esperan ese
   * bloqueo, confirma. Así la carrera ocurre siempre.
   */
  async whileBlocked(
    hold: () => Promise<unknown>,
    start: () => Promise<Reply>[],
    /** El pool que debe quedar esperando: el de la api o el de la plataforma. */
    applicationName: 'erp-api' | 'erp-api-platform' = 'erp-api',
  ): Promise<Reply[]> {
    let replies: Promise<Reply>[] = [];
    await this.admin.query('BEGIN');
    try {
      await hold();
      replies = start();
      await waitFor('the api to wait for a lock', () =>
        this.postgres.as('postgres', async (client) => {
          const { rowCount } = await client.query(
            `SELECT 1 FROM pg_stat_activity
             WHERE application_name = $1 AND wait_event_type = 'Lock'`,
            [applicationName],
          );
          return rowCount === replies.length ? true : undefined;
        }),
      );
    } finally {
      await this.admin.query('COMMIT');
    }
    return Promise.all(replies);
  }
}
