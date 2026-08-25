import 'dotenv/config';
import { DataSource } from 'typeorm';

/**
 * `DataSource` usado exclusivamente por la CLI de TypeORM
 * (`npm run typeorm` / `migration:generate` / `migration:run` /
 * `migration:revert`, ver package.json). No se importa desde `main.ts`:
 * el bootstrap de Nest arma su propia conexión vía `TypeOrmModule.forRootAsync`
 * en `app.module.ts`, usando `ConfigService` en vez de leer `process.env`
 * directamente.
 *
 * `synchronize` queda siempre en `false`: el esquema se gestiona
 * exclusivamente vía migraciones versionadas, nunca auto-sincronizado
 * (evita drift silencioso contra el diccionario de datos de CLAUDE.md).
 */
// Un solo export (default) a propósito: el CLI de TypeORM falla con
// "must contain only one export of DataSource instance" si además hay
// un named export apuntando a la misma instancia.
export default new DataSource({
  type: 'postgres',
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT ?? 5432),
  username: process.env.DB_USERNAME,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  entities: [`${__dirname}/../modules/**/entities/*.entity{.ts,.js}`],
  migrations: [`${__dirname}/../migrations/*{.ts,.js}`],
  synchronize: false,
});
