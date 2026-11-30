import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { settlesWithin } from '../shutdown/deadline';

const PING_TIMEOUT_MS = 1500;

export interface HealthProbes {
  /** Envía `PING` por la conexión propia de salud. */
  pingValkey(): Promise<unknown>;
  /** `true` mientras los workers están consumiendo sus colas. */
  workersRunning(): boolean;
}

export interface HealthReport {
  status: 'ok' | 'error';
  checks: { valkey: 'up' | 'down'; workers: 'running' | 'stopped' };
}

/** Comprueba Valkey con límite de tiempo, así la salud nunca se queda colgada. */
export async function checkHealth(
  probes: HealthProbes,
  timeoutMs = PING_TIMEOUT_MS,
): Promise<HealthReport> {
  let replied = false;
  const ping = Promise.resolve()
    .then(() => probes.pingValkey())
    .then((reply) => {
      replied = reply === 'PONG';
    })
    .catch(() => {
      // Un fallo equivale a "caído"; la conexión ya registra la causa.
    });
  await settlesWithin(ping, timeoutMs);

  const workers = probes.workersRunning() ? 'running' : 'stopped';
  const valkey = replied ? 'up' : 'down';
  return {
    status: replied && workers === 'running' ? 'ok' : 'error',
    checks: { valkey, workers },
  };
}

/** Servidor interno con `GET /health`: 200 si todo está bien y 503 si no. */
export function createHealthServer(
  probes: HealthProbes,
  timeoutMs?: number,
): Server {
  return createServer((request, response) => {
    if (request.method !== 'GET' || request.url !== '/health') {
      response.writeHead(404).end();
      return;
    }
    void checkHealth(probes, timeoutMs).then((report) => {
      response
        .writeHead(report.status === 'ok' ? 200 : 503, {
          'content-type': 'application/json',
          'cache-control': 'no-store',
        })
        .end(JSON.stringify(report));
    });
  });
}

/** Escucha en `port` (0 elige uno libre) y devuelve el puerto usado. */
export function listen(server: Server, port: number): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, () => {
      server.off('error', reject);
      resolve((server.address() as AddressInfo).port);
    });
  });
}

/** Cierra el servidor sin esperar a conexiones que sigan abiertas. */
export function closeServer(server: Server): Promise<void> {
  return new Promise((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections();
  });
}
