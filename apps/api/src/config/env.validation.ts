import { z } from 'zod';

const LOG_LEVELS = [
  'fatal',
  'error',
  'warn',
  'info',
  'debug',
  'trace',
  'silent',
] as const;

/** Una variable vacía (`LOG_LEVEL=`) cuenta como ausente. */
function emptyAsMissing<T extends z.ZodType>(schema: T) {
  return z.preprocess((value) => (value === '' ? undefined : value), schema);
}

function parseUrl(value: string): URL | null {
  return URL.canParse(value) ? new URL(value) : null;
}

/**
 * URL de PostgreSQL que debe entrar con un rol concreto. Así un proceso no puede
 * arrancar con la credencial de otro (un superusuario o el dueño del esquema no
 * quedan sujetos a la seguridad por filas como la aplicación).
 */
function postgresUrl(role: string) {
  return z.string({ error: 'es obligatoria' }).refine(
    (value) => {
      const url = parseUrl(value);
      return (
        url !== null &&
        ['postgres:', 'postgresql:'].includes(url.protocol) &&
        url.username === role &&
        // `pg` deja que `?user=` reemplace al usuario de la URL.
        !url.searchParams.has('user')
      );
    },
    { error: `debe ser una URL postgresql:// con el usuario ${role}` },
  );
}

const valkeyUrl = z.string({ error: 'es obligatoria' }).refine(
  (value) => {
    const url = parseUrl(value);
    return url !== null && ['redis:', 'rediss:'].includes(url.protocol);
  },
  { error: 'debe ser una URL redis:// o rediss://' },
);

/**
 * Una dirección pública, que se entrega ya como origen (esquema, host y puerto).
 * `APP_URL` se compara así con la cabecera `Origin`.
 */
const publicOrigin = z
  .string({ error: 'es obligatoria' })
  .refine(
    (value) => {
      const url = parseUrl(value);
      return (
        url !== null &&
        ['http:', 'https:'].includes(url.protocol) &&
        url.username === '' &&
        url.password === '' &&
        url.pathname === '/' &&
        url.search === '' &&
        url.hash === ''
      );
    },
    {
      error: 'debe ser una URL http(s):// sin ruta, consulta ni credenciales',
    },
  )
  .transform((value) => new URL(value).origin);

const required = z.string({ error: 'es obligatoria' }).min(1, 'es obligatoria');

/** API S3 de Garage. Las claves van en sus variables, nunca en la URL. */
const s3Endpoint = z.string({ error: 'es obligatoria' }).refine(
  (value) => {
    const url = parseUrl(value);
    return (
      url !== null &&
      ['http:', 'https:'].includes(url.protocol) &&
      url.username === '' &&
      url.password === ''
    );
  },
  { error: 'debe ser una URL http(s):// sin credenciales' },
);

const MIN_SECRET_LENGTH = 32;
const secret = z
  .string({ error: 'es obligatoria' })
  .min(
    MIN_SECRET_LENGTH,
    `debe tener al menos ${MIN_SECRET_LENGTH} caracteres`,
  );

const logLevel = emptyAsMissing(
  z
    .enum(LOG_LEVELS, { error: `debe ser uno de: ${LOG_LEVELS.join(', ')}` })
    .default('info'),
);

const PORT_ERROR = 'debe ser un número de puerto';
const port = z.coerce
  .number({ error: PORT_ERROR })
  .int(PORT_ERROR)
  .min(1, PORT_ERROR)
  .max(65535, PORT_ERROR);

/**
 * Variables de la api. Sus claves son además la lista de lo que el arranque
 * local copia desde `.env`: `DATABASE_URL_MIGRATIONS` no debe agregarse nunca.
 */
export const apiEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production'], {
    error: 'debe ser development, test o production',
  }),
  LOG_LEVEL: logLevel,
  API_PORT: emptyAsMissing(port.default(3000)),
  DATABASE_URL: postgresUrl('erp_app'),
  /** Pool aparte, solo para el módulo del operador (`PlatformDb`). */
  DATABASE_URL_PLATFORM: postgresUrl('erp_platform'),
  VALKEY_URL: valkeyUrl,
  APP_URL: publicOrigin,
  /** Firma las cookies de sesión de Better Auth. Cambiarlo cierra todas las sesiones. */
  BETTER_AUTH_SECRET: secret,
  S3_ENDPOINT: s3Endpoint,
  S3_REGION: required,
  /** Bucket público (fotos): el único que la api puede leer y escribir. */
  S3_MEDIA_BUCKET: required,
  /**
   * Llave propia de la api, con permiso solo sobre `S3_MEDIA_BUCKET`. No es
   * `S3_ACCESS_KEY_ID`, que además llega al bucket privado.
   */
  S3_MEDIA_ACCESS_KEY_ID: required,
  S3_MEDIA_SECRET_ACCESS_KEY: required,
  /** Origen de las fotos solo en desarrollo; fuera de él sale de `APP_URL`. */
  MEDIA_PUBLIC_URL: emptyAsMissing(publicOrigin.optional()),
});

// Aparte de `apiEnvSchema`, porque zod no deja hacer `pick` de un objeto con reglas.
const checkedApiEnvSchema = apiEnvSchema.superRefine((env, context) => {
  if (env.MEDIA_PUBLIC_URL !== undefined && env.NODE_ENV !== 'development') {
    context.addIssue({
      code: 'custom',
      path: ['MEDIA_PUBLIC_URL'],
      message: 'solo se admite con NODE_ENV=development',
    });
  }
});

/**
 * Variables de los comandos `platform:create` y `business:create`: un
 * subconjunto de las de la api, así corren dentro de su contenedor.
 */
export const commandEnvSchema = apiEnvSchema.pick({
  NODE_ENV: true,
  LOG_LEVEL: true,
  DATABASE_URL_PLATFORM: true,
  VALKEY_URL: true,
  APP_URL: true,
});

/** Variables del paso de migraciones, el único que usa `erp_owner`. */
export const migrationsEnvSchema = z.object({
  LOG_LEVEL: logLevel,
  DATABASE_URL_MIGRATIONS: postgresUrl('erp_owner'),
});

export type ApiEnv = z.infer<typeof apiEnvSchema>;
export type CommandEnv = z.infer<typeof commandEnvSchema>;
export type MigrationsEnv = z.infer<typeof migrationsEnvSchema>;

/** Error de configuración. El mensaje nombra variables, nunca sus valores. */
export class EnvValidationError extends Error {
  override readonly name = 'EnvValidationError';
}

function parseEnvWith<T extends z.ZodType>(
  schema: T,
  source: Record<string, string | undefined>,
): z.infer<T> {
  const result = schema.safeParse(source);
  if (!result.success) {
    const problems = result.error.issues.map(
      (issue) => `${issue.path.join('.')}: ${issue.message}`,
    );
    throw new EnvValidationError(
      `Configuración inválida. ${problems.join('; ')}`,
    );
  }
  return result.data;
}

/**
 * Valida el entorno de la api.
 *
 * @param source Normalmente `process.env`.
 * @returns Solo las variables que la api usa, con sus valores por defecto.
 * @throws {EnvValidationError} Si falta una variable o no es válida.
 */
export function parseApiEnv(
  source: Record<string, string | undefined>,
): ApiEnv {
  return parseEnvWith(checkedApiEnvSchema, source);
}

/**
 * Valida el entorno de un comando de la plataforma.
 *
 * @throws {EnvValidationError} Si falta una variable o no es válida.
 */
export function parseCommandEnv(
  source: Record<string, string | undefined>,
): CommandEnv {
  return parseEnvWith(commandEnvSchema, source);
}

/**
 * Valida el entorno del paso de migraciones.
 *
 * @throws {EnvValidationError} Si falta una variable o no es válida.
 */
export function parseMigrationsEnv(
  source: Record<string, string | undefined>,
): MigrationsEnv {
  return parseEnvWith(migrationsEnvSchema, source);
}
