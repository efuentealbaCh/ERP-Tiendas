import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { Client } from 'pg';
import {
  GenericContainer,
  Wait,
  type StartedTestContainer,
} from 'testcontainers';
import type { MediaStorageEnv } from '../../src/infra/storage/media-storage';
import { GARAGE_IMAGE, POSTGRES_IMAGE, VALKEY_IMAGE } from './images';

/** El mismo script de primer arranque que usa Compose: roles y permisos. */
const INIT_DIRECTORY = path.resolve(
  import.meta.dirname,
  '../../../../infra/postgres/init',
);
const DATABASE = 'erp_test';

/** Claves de prueba, reconocibles para comprobar que no se filtran. */
export const PASSWORDS = {
  postgres: 'pw-superuser-4f1c',
  erp_owner: 'pw-owner-8a2d',
  erp_app: 'pw-app-b73e',
  erp_platform: 'pw-platform-19c5',
  valkey: 'pw-valkey-d0a6',
} as const;

export type DatabaseRole = Exclude<keyof typeof PASSWORDS, 'valkey'>;

/** `localhost` puede resolver a `::1`, donde Docker Desktop se cuelga. */
function hostOf(container: StartedTestContainer): string {
  const host = container.getHost();
  return host === 'localhost' ? '127.0.0.1' : host;
}

export interface TestPostgres {
  readonly container: StartedTestContainer;
  url(role: DatabaseRole, password?: string): string;
  /** Abre una conexión, ejecuta `work` y la cierra. */
  as<T>(role: DatabaseRole, work: (client: Client) => Promise<T>): Promise<T>;
}

export async function startPostgres(): Promise<TestPostgres> {
  const container = await new GenericContainer(POSTGRES_IMAGE)
    .withEnvironment({
      POSTGRES_USER: 'postgres',
      POSTGRES_PASSWORD: PASSWORDS.postgres,
      POSTGRES_DB: DATABASE,
      ERP_OWNER_PASSWORD: PASSWORDS.erp_owner,
      ERP_APP_PASSWORD: PASSWORDS.erp_app,
      ERP_PLATFORM_PASSWORD: PASSWORDS.erp_platform,
    })
    .withCopyDirectoriesToContainer([
      { source: INIT_DIRECTORY, target: '/docker-entrypoint-initdb.d' },
    ])
    .withExposedPorts(5432)
    // La misma comprobación de compose.yaml: por TCP y con los tres roles.
    .withHealthCheck({
      test: [
        'CMD-SHELL',
        `psql -qtAX -h 127.0.0.1 -U postgres -d ${DATABASE} -c "SELECT count(*) FROM pg_roles WHERE rolname IN ('erp_owner', 'erp_app', 'erp_platform')" | grep -qx 3`,
      ],
      interval: 1_000,
      timeout: 5_000,
      retries: 60,
    })
    .withWaitStrategy(Wait.forHealthCheck())
    .start();

  const url = (role: DatabaseRole, password: string = PASSWORDS[role]) =>
    `postgresql://${role}:${password}@${hostOf(container)}:${container.getMappedPort(5432)}/${DATABASE}`;

  return {
    container,
    url,
    async as(role, work) {
      const client = new Client({ connectionString: url(role) });
      await client.connect();
      try {
        return await work(client);
      } finally {
        await client.end();
      }
    },
  };
}

export interface TestValkey {
  readonly container: StartedTestContainer;
  url(password?: string): string;
  /** Ejecuta `valkey-cli` dentro del contenedor. */
  cli(...command: string[]): Promise<string>;
}

export async function startValkey(): Promise<TestValkey> {
  const container = await new GenericContainer(VALKEY_IMAGE)
    .withCommand([
      'valkey-server',
      '--appendonly',
      'yes',
      '--maxmemory-policy',
      'noeviction',
      '--requirepass',
      PASSWORDS.valkey,
    ])
    .withExposedPorts(6379)
    .withWaitStrategy(Wait.forLogMessage(/Ready to accept connections/))
    .start();

  return {
    container,
    url: (password: string = PASSWORDS.valkey) =>
      `redis://:${password}@${hostOf(container)}:${container.getMappedPort(6379)}`,
    async cli(...command) {
      const result = await container.exec(['valkey-cli', ...command], {
        env: { REDISCLI_AUTH: PASSWORDS.valkey },
      });
      return result.output;
    },
  };
}

const GARAGE_CONFIG = path.resolve(
  import.meta.dirname,
  '../../../../infra/garage/garage.toml',
);

export interface TestGarage {
  readonly container: StartedTestContainer;
  /** API S3. */
  readonly s3Url: string;
  /** Lectura anónima de los buckets con acceso web; el `Host` elige cuál. */
  readonly webUrl: string;
  readonly mediaBucket: string;
  readonly privateBucket: string;
  /** La llave de la api: solo el bucket público. */
  readonly mediaKey: { readonly id: string; readonly secret: string };
  /** Las variables con que la api usa este Garage. */
  readonly env: MediaStorageEnv;
}

/** Garage con los buckets y la llave de la api como los deja `garage-init.sh`. */
export async function startGarage(): Promise<TestGarage> {
  const container = await new GenericContainer(GARAGE_IMAGE)
    .withEnvironment({
      GARAGE_RPC_SECRET: '1f'.repeat(32),
      GARAGE_ADMIN_TOKEN: '2e'.repeat(32),
    })
    .withCopyFilesToContainer([
      { source: GARAGE_CONFIG, target: '/etc/garage.toml' },
    ])
    .withExposedPorts(3900, 3902)
    // La imagen solo trae el binario: no hay shell con que esperar los puertos.
    .withHealthCheck({
      test: ['CMD', '/garage', 'status'],
      interval: 1_000,
      timeout: 5_000,
      retries: 60,
    })
    .withWaitStrategy(Wait.forHealthCheck())
    .start();

  const garage = async (...command: string[]) => {
    const result = await container.exec(['/garage', ...command], {
      env: { RUST_LOG: 'warn' },
    });
    if (result.exitCode !== 0) {
      throw new Error(`garage ${command[0]} ${command[1]} failed`);
    }
    return result.stdout.trim();
  };
  const mediaBucket = 'erp-media';
  const privateBucket = 'erp-private';
  const mediaKey = { id: `GK${'a1'.repeat(12)}`, secret: 'b2'.repeat(32) };
  const { id, secret } = mediaKey;

  const [nodeId] = (await garage('node', 'id', '-q')).split('@');
  await garage('layout', 'assign', '-z', 'dc1', '-c', '1GB', nodeId!);
  await garage('layout', 'apply', '--version', '1');
  await garage('key', 'import', '--yes', '-n', 'erp-api-media', id, secret);
  await garage('bucket', 'create', privateBucket);
  await garage('bucket', 'create', mediaBucket);
  await garage(
    'bucket',
    'allow',
    '--read',
    '--write',
    mediaBucket,
    '--key',
    id,
  );
  await garage('bucket', 'website', '--allow', mediaBucket);

  const urlOf = (port: number) =>
    `http://${hostOf(container)}:${container.getMappedPort(port)}`;
  return {
    container,
    s3Url: urlOf(3900),
    webUrl: urlOf(3902),
    mediaBucket,
    privateBucket,
    mediaKey,
    env: {
      S3_ENDPOINT: urlOf(3900),
      S3_REGION: 'garage',
      S3_MEDIA_BUCKET: mediaBucket,
      S3_MEDIA_ACCESS_KEY_ID: id,
      S3_MEDIA_SECRET_ACCESS_KEY: secret,
    },
  };
}

/**
 * Congela un contenedor: las conexiones siguen abiertas pero nadie responde. Es
 * la caída que deja colgado a un cliente sin plazos.
 */
export function pause(container: StartedTestContainer): void {
  execFileSync('docker', ['pause', container.getId()], { stdio: 'ignore' });
}

export function unpause(container: StartedTestContainer): void {
  execFileSync('docker', ['unpause', container.getId()], { stdio: 'ignore' });
}
