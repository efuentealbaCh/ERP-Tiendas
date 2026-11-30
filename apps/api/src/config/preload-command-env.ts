/**
 * Solo para `pnpm platform:create` y `pnpm business:create` en local: carga
 * desde el `.env` de la raíz las variables de esos comandos y ninguna otra. En
 * la imagen de la api el entorno ya las trae.
 */
import dns from 'node:dns';
import { commandEnvSchema } from './env.validation';
import { loadEnvFile, ROOT_ENV_FILE } from './load-env-file';

dns.setDefaultResultOrder('ipv4first');
loadEnvFile(ROOT_ENV_FILE, Object.keys(commandEnvSchema.shape), process.env);
