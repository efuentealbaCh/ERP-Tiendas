/**
 * Solo desarrollo local (`node --require`, script `dev:run`): carga desde el
 * `.env` de la raíz las variables de los workers y ninguna otra. En producción
 * el entorno lo entrega Compose y este archivo no se usa.
 */
import dns from 'node:dns';
import { envSchema } from './env.validation';
import { loadEnvFile, ROOT_ENV_FILE } from './load-env-file';

// Docker Desktop en Windows puede colgarse con `localhost` resuelto a `::1`.
dns.setDefaultResultOrder('ipv4first');
loadEnvFile(ROOT_ENV_FILE, Object.keys(envSchema.shape), process.env);
