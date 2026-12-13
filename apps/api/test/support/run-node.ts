import { spawn } from 'node:child_process';
import { createServer, type AddressInfo } from 'node:net';
import path from 'node:path';
import { waitFor } from './wait-for';

export const API_ROOT = path.resolve(import.meta.dirname, '../..');
const SIGNAL_FIXTURE = path.join(
  API_ROOT,
  'test/fixtures/signal-from-stdin.cjs',
);

/** Variables del sistema que Node necesita; nada de la configuración de la app. */
function systemEnv(): NodeJS.ProcessEnv {
  const names = ['PATH', 'Path', 'SystemRoot', 'TEMP', 'TMP', 'HOME'];
  return Object.fromEntries(
    names.flatMap((name) =>
      process.env[name] === undefined ? [] : [[name, process.env[name]]],
    ),
  );
}

/**
 * Ejecuta un archivo compilado (`dist/…`) en otro proceso, con un entorno que
 * contiene **solo** lo indicado.
 */
export function runNode(
  script: string,
  env: Record<string, string>,
  args: readonly string[] = [],
) {
  const useStdinSignal = process.platform === 'win32';
  const child = spawn(
    process.execPath,
    [
      '--no-env-file',
      ...(useStdinSignal ? ['--preload', SIGNAL_FIXTURE] : []),
      path.join(API_ROOT, script),
      ...args,
    ],
    { env: { ...systemEnv(), ...env }, stdio: 'pipe' },
  );

  let output = '';
  child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString()));
  child.stderr.on('data', (chunk: Buffer) => (output += chunk.toString()));
  const exited = new Promise<number | null>((resolve) => {
    child.on('exit', (code) => resolve(code));
  });

  return {
    output: () => output,
    exited,
    /** Espera una línea de log con ese mensaje. */
    logged: (message: string) =>
      waitFor(
        `log "${message}"`,
        () => (output.includes(`"msg":"${message}"`) ? true : undefined),
        20_000,
      ),
    sigterm(): void {
      if (useStdinSignal) child.stdin.write('SIGTERM\n');
      else child.kill('SIGTERM');
    },
    kill(): void {
      if (child.exitCode === null) child.kill('SIGKILL');
    },
  };
}

export type NodeProcess = ReturnType<typeof runNode>;

export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;
      server.close(() => resolve(port));
    });
  });
}
