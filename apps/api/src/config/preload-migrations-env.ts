/**
 * Solo para `pnpm db:migrate` en local: carga desde el `.env` de la raíz las
 * variables del paso de migraciones y ninguna otra.
 */
import dns from 'node:dns';
import { migrationsEnvSchema } from './env.validation';
import { loadEnvFile, ROOT_ENV_FILE } from './load-env-file';

dns.setDefaultResultOrder('ipv4first');
loadEnvFile(ROOT_ENV_FILE, Object.keys(migrationsEnvSchema.shape), process.env);
