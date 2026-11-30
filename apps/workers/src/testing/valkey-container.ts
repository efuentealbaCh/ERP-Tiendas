import { GenericContainer, Wait } from 'testcontainers';

/** La misma imagen que `compose.yaml`: se actualizan juntas. */
export const VALKEY_IMAGE = 'valkey/valkey:8.1.10-alpine';
const PASSWORD = 'integration-test-only';

export interface TestValkey {
  url: string;
  /** Deja el servidor conectado pero sin responder durante `ms`. */
  pause(ms: number): Promise<void>;
  /** Detiene y elimina el contenedor. Se puede llamar más de una vez. */
  stop(): Promise<void>;
}

/** Valkey efímero configurado como el de `compose.yaml`. */
export async function startValkey(): Promise<TestValkey> {
  const container = await new GenericContainer(VALKEY_IMAGE)
    .withCommand([
      'valkey-server',
      '--appendonly',
      'yes',
      '--maxmemory-policy',
      'noeviction',
      '--requirepass',
      PASSWORD,
    ])
    .withExposedPorts(6379)
    .withWaitStrategy(Wait.forLogMessage('Ready to accept connections'))
    .start();

  const host =
    container.getHost() === 'localhost' ? '127.0.0.1' : container.getHost();
  let stopped = false;

  return {
    url: `redis://:${PASSWORD}@${host}:${container.getMappedPort(6379)}`,
    async pause(ms) {
      const { exitCode } = await container.exec([
        'valkey-cli',
        '--no-auth-warning',
        '-a',
        PASSWORD,
        'CLIENT',
        'PAUSE',
        String(ms),
        'ALL',
      ]);
      if (exitCode !== 0) throw new Error('CLIENT PAUSE failed');
    },
    async stop() {
      if (stopped) return;
      stopped = true;
      await container.stop();
    },
  };
}
