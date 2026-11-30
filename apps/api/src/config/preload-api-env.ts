/**
 * Solo desarrollo local (`node --require`, script `watch:start`): carga desde el
 * `.env` de la raíz las variables de la api y ninguna otra. En producción el
 * entorno lo entrega Compose y este archivo no se usa.
 */
import dns from 'node:dns';
import { apiEnvSchema } from './env.validation';
import { loadEnvFile, ROOT_ENV_FILE } from './load-env-file';

// Docker Desktop en Windows puede colgarse con `localhost` resuelto a `::1`.
dns.setDefaultResultOrder('ipv4first');
loadEnvFile(ROOT_ENV_FILE, Object.keys(apiEnvSchema.shape), process.env);
