import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * Empieza a escuchar.
 *
 * @param port Con 0 el sistema elige un puerto libre (pruebas).
 * @param host Sin valor escucha en todas las interfaces.
 * @throws Si el puerto está ocupado.
 */
export function listen(
  server: Server,
  port: number,
  host?: string,
): Promise<AddressInfo> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.off('error', reject);
      resolve(server.address() as AddressInfo);
    });
  });
}

/**
 * Deja de aceptar conexiones y espera las solicitudes en curso. Cumplido el
 * plazo, corta las que queden.
 */
export function closeHttpServer(
  server: Server,
  drainMs: number,
): Promise<void> {
  if (!server.listening) return Promise.resolve();
  return new Promise((resolve, reject) => {
    // Una conexión keep-alive queda abierta al terminar su solicitud.
    const sweep = setInterval(() => server.closeIdleConnections(), 100);
    const force = setTimeout(() => server.closeAllConnections(), drainMs);
    server.close((error) => {
      clearInterval(sweep);
      clearTimeout(force);
      if (error) reject(error);
      else resolve();
    });
  });
}
