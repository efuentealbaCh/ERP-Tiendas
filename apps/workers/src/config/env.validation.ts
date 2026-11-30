import { z } from 'zod';

/**
 * Variables que los workers usan hoy. Cada procesador que se agregue declara
 * aquí las suyas (SMTP, S3, VAPID…); las demás del entorno se ignoran.
 */
export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']),
  VALKEY_URL: z.url({ protocol: /^rediss?$/ }),
  HEALTH_PORT: z.coerce.number().int().min(1).max(65535).default(3001),
});

export type Env = z.infer<typeof envSchema>;

/**
 * Valida el entorno al arrancar.
 *
 * @returns las variables ya convertidas a su tipo.
 * @throws Error que nombra las variables inválidas sin incluir sus valores,
 * porque `VALKEY_URL` lleva la contraseña.
 */
export function validateEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(source);
  if (result.success) return result.data;
  const problems = result.error.issues
    .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
    .join('; ');
  throw new Error(`Invalid environment: ${problems}`);
}
