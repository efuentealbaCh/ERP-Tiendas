import {
  describe,
  expect,
  it,
  beforeAll,
  afterAll,
  beforeEach,
} from 'bun:test';
/**
 * `pnpm platform:create` y `pnpm business:create`: los archivos compilados, en
 * otro proceso y solo con sus variables, como dentro de la imagen de la api.
 */
import {
  EMAIL_QUEUE,
  type AccountSetupEmailPayload,
  type InvitationEmailPayload,
} from '@app/types';
import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import { Client } from 'pg';
import { runMigrations } from '../src/infra/database/migrator';
import { captureLogger } from './support/capture-logger';
import {
  startPostgres,
  startValkey,
  type TestPostgres,
  type TestValkey,
} from './support/containers';
import { runNode } from './support/run-node';

const APP_URL = 'https://erp.test';

let postgres: TestPostgres;
let valkey: TestValkey;
let admin: Client;
let connection: Redis;
let queue: Queue;

beforeAll(async () => {
  [postgres, valkey] = await Promise.all([startPostgres(), startValkey()]);
  await runMigrations({
    connectionString: postgres.url('erp_owner'),
    logger: captureLogger().logger,
  });
  admin = new Client({ connectionString: postgres.url('postgres') });
  await admin.connect();
  connection = new Redis(valkey.url(), { maxRetriesPerRequest: null });
  queue = new Queue(EMAIL_QUEUE, { connection });
});

afterAll(async () => {
  await queue?.close();
  connection?.disconnect();
  await admin?.end();
  await Promise.all([postgres?.container.stop(), valkey?.container.stop()]);
});

async function sql<R extends object>(text: string, params: unknown[] = []) {
  return (await admin.query(text, params)).rows as R[];
}

async function run(
  command: 'platform-create' | 'business-create',
  args: string[],
  env: Record<string, string> = {},
) {
  const child = runNode(
    `dist/cli/${command}.js`,
    {
      NODE_ENV: 'test',
      DATABASE_URL_PLATFORM: postgres.url('erp_platform'),
      VALKEY_URL: valkey.url(),
      APP_URL,
      ...env,
    },
    args,
  );
  try {
    const code = await child.exited;
    return { code, output: child.output() };
  } finally {
    child.kill();
  }
}

async function emailsTo(address: string) {
  const jobs = await queue.getJobs(['waiting', 'delayed'], 0, -1, true);
  return jobs.filter(
    (job) => (job.data as { to: string }).to === address,
  ) as unknown as {
    id: string;
    name: string;
    data: InvitationEmailPayload & AccountSetupEmailPayload;
  }[];
}

const userByEmail = (email: string) =>
  sql<{
    id: string;
    name: string;
    password_changed_at: Date | null;
    is_platform_admin: boolean;
  }>(
    `SELECT id, name, password_changed_at, is_platform_admin FROM users
     WHERE email = $1`,
    [email],
  );

let counter = 0;
const newEmail = () => `cli${(counter += 1)}-${Date.now()}@ejemplo.cl`;

describe('platform:create', () => {
  it('creates an operator without a password and sends the activation', async () => {
    const email = newEmail();

    const result = await run('platform-create', [` ${email.toUpperCase()} `]);

    expect(result.code).toBe(0);
    const [user] = await userByEmail(email);
    expect(user).toEqual({
      id: expect.any(String),
      name: 'Operador',
      password_changed_at: null,
      is_platform_admin: true,
    });
    const emails = await emailsTo(email);
    expect(emails).toHaveLength(1);
    expect(emails[0]!.name).toBe('account-setup');
    expect(emails[0]!.id).toMatch(/^email-account_setup-[0-9a-f-]{36}$/);
    expect(emails[0]!.data.link).toMatch(
      /^https:\/\/erp\.test\/recuperar#token=[\w-]{43}$/,
    );
    expect(
      await sql(
        `SELECT business_id, actor_kind, actor_user_id, actor_name, entity,
                after
         FROM audit_log WHERE entity_id = $1`,
        [user!.id],
      ),
    ).toEqual([
      {
        business_id: null,
        actor_kind: 'platform',
        actor_user_id: null,
        actor_name: 'Plataforma',
        entity: 'user',
        after: { isPlatformAdmin: true },
      },
    ]);
    // Ni el correo ni el enlace salen por la consola.
    expect(result.output).not.toContain(email);
    expect(result.output).not.toContain('#token=');
  });

  it('can be repeated: one account, one record and one usable link', async () => {
    const email = newEmail();
    await run('platform-create', [email]);

    const again = await run('platform-create', [email]);

    expect(again.code).toBe(0);
    const [user, other] = await userByEmail(email);
    expect(other).toBeUndefined();
    expect(
      await sql('SELECT 1 FROM audit_log WHERE entity_id = $1', [user!.id]),
    ).toHaveLength(1);
    expect(
      await sql(
        `SELECT 1 FROM one_time_tokens WHERE user_id = $1 AND used_at IS NULL`,
        [user!.id],
      ),
    ).toHaveLength(1);
  });

  it('only marks an account that already has a password', async () => {
    const email = newEmail();
    const [row] = await sql<{ id: string }>(
      `INSERT INTO users (email, name, password_changed_at)
       VALUES ($1, 'Ya Existe', now()) RETURNING id`,
      [email],
    );

    const result = await run('platform-create', [email]);

    expect(result.code).toBe(0);
    expect(await userByEmail(email)).toEqual([
      {
        id: row!.id,
        name: 'Ya Existe',
        password_changed_at: expect.any(Date),
        is_platform_admin: true,
      },
    ]);
    expect(await emailsTo(email)).toEqual([]);
    expect(
      await sql('SELECT 1 FROM one_time_tokens WHERE user_id = $1', [row!.id]),
    ).toEqual([]);
  });

  it('refuses a deactivated account', async () => {
    const email = newEmail();
    await sql(
      `INSERT INTO users (email, name, active) VALUES ($1, 'Baja', false)`,
      [email],
    );

    const result = await run('platform-create', [email]);

    expect(result.code).toBe(1);
    expect(result.output).toContain('desactivada');
    expect((await userByEmail(email))[0]).toMatchObject({
      is_platform_admin: false,
    });
  });

  it('keeps the account and says so when the email cannot be queued', async () => {
    const email = newEmail();

    const result = await run('platform-create', [email], {
      VALKEY_URL: 'redis://:x@127.0.0.1:1',
    });

    expect(result.code).toBe(0);
    expect(result.output).toContain('no se pudo encolar');
    expect(await userByEmail(email)).toHaveLength(1);
  });

  it.each([[[]], [['no-es-un-correo']], [['a@ejemplo.cl', 'sobra']]])(
    'explains how to use it with the arguments %j',
    async (args) => {
      const result = await run('platform-create', args);

      expect(result.code).toBe(1);
      expect(result.output).toContain('pnpm platform:create <email>');
    },
  );

  it('names the missing variables, never their values', async () => {
    const result = await run('platform-create', ['a@ejemplo.cl'], {
      DATABASE_URL_PLATFORM: 'postgresql://erp_app:pw-secreta@localhost/erp',
    });

    expect(result.code).toBe(1);
    expect(result.output).toContain('DATABASE_URL_PLATFORM');
    expect(result.output).not.toContain('pw-secreta');
  });
});

describe('business:create', () => {
  const createOperator = async (active = true) => {
    const email = newEmail();
    const [row] = await sql<{ id: string }>(
      `INSERT INTO users (email, name, is_platform_admin, active)
       VALUES ($1, 'Operadora', true, $2) RETURNING id`,
      [email, active],
    );
    return { id: row!.id, email };
  };

  const invitationsFor = (email: string) =>
    sql<{ invited_by_user_id: string; name: string; business_id: string }>(
      `SELECT i.invited_by_user_id, b.name, i.business_id
       FROM invitations i JOIN businesses b ON b.id = i.business_id
       WHERE i.email = $1`,
      [email],
    );

  // Los operadores de las pruebas anteriores no deben contar.
  beforeEach(() => sql('UPDATE users SET is_platform_admin = false'));

  it('uses the only active operator', async () => {
    const operator = await createOperator();
    await createOperator(false);
    const owner = newEmail();

    const result = await run('business-create', ['  Mi   Almacén ', owner]);

    expect(result.code).toBe(0);
    const rows = await invitationsFor(owner);
    expect(rows).toEqual([
      {
        invited_by_user_id: operator.id,
        name: 'Mi Almacén',
        business_id: expect.any(String),
      },
    ]);
    expect(result.output).toContain(rows[0]!.business_id);
    expect(await emailsTo(owner)).toEqual([
      expect.objectContaining({ name: 'invitation' }),
    ]);
    expect(result.output).not.toContain(owner);
    expect(result.output).not.toContain('#token=');
    expect(
      await sql(
        `SELECT action, actor_user_id FROM audit_log
         WHERE business_id = $1 ORDER BY at, id`,
        [rows[0]!.business_id],
      ),
    ).toEqual([
      { action: 'business.created', actor_user_id: operator.id },
      { action: 'invitation.created', actor_user_id: operator.id },
    ]);
  });

  it('uses the operator given with --operator', async () => {
    await createOperator();
    const chosen = await createOperator();
    const owner = newEmail();

    const result = await run('business-create', [
      'Con Operador',
      owner,
      '--operator',
      chosen.email.toUpperCase(),
    ]);

    expect(result.code).toBe(0);
    expect((await invitationsFor(owner))[0]).toMatchObject({
      invited_by_user_id: chosen.id,
    });
  });

  it.each<[string, number, string]>([
    ['there is no operator', 0, 'No hay ningún operador activo'],
    ['there are several', 2, 'Hay varios operadores activos'],
  ])('fails when %s and none is given', async (_case, operators, message) => {
    for (let i = 0; i < operators; i++) await createOperator();
    const owner = newEmail();

    const result = await run('business-create', ['Sin Operador', owner]);

    expect(result.code).toBe(1);
    expect(result.output).toContain(message);
    expect(await invitationsFor(owner)).toEqual([]);
  });

  it.each(['unknown', 'inactive', 'not an operator'])(
    'fails when --operator is %s',
    async (kind) => {
      await createOperator();
      let email = 'nadie@ejemplo.cl';
      if (kind === 'inactive') email = (await createOperator(false)).email;
      if (kind === 'not an operator') {
        email = newEmail();
        await sql(`INSERT INTO users (email, name) VALUES ($1, 'Otro')`, [
          email,
        ]);
      }
      const owner = newEmail();

      const result = await run('business-create', [
        'Mal Operador',
        owner,
        '--operator',
        email,
      ]);

      expect(result.code).toBe(1);
      expect(result.output).toContain('no es un operador activo');
      expect(result.output).not.toContain(email);
      expect(await invitationsFor(owner)).toEqual([]);
    },
  );

  it.each([
    [['Solo nombre']],
    [['   ', 'a@ejemplo.cl']],
    [['x'.repeat(101), 'a@ejemplo.cl']],
    [['Nombre', 'sin-arroba']],
    [['Nombre', 'a@ejemplo.cl', '--otra']],
  ])('explains how to use it with the arguments %j', async (args) => {
    await createOperator();

    const result = await run('business-create', args);

    expect(result.code).toBe(1);
    expect(result.output).toContain(
      'pnpm business:create <name> <owner-email>',
    );
  });
});
