import { z } from 'zod';

/** Una variable vacía (`SMTP_USER=`) cuenta como ausente. */
const optionalText = z.preprocess(
  (value) => (value === '' ? undefined : value),
  z.string().optional(),
);

const port = z.coerce.number().int().min(1).max(65535);

/**
 * Variables que los workers usan hoy. Cada procesador que se agregue declara
 * aquí las suyas (S3, VAPID…); las demás del entorno se ignoran.
 */
export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']),
    VALKEY_URL: z.url({ protocol: /^rediss?$/ }),
    HEALTH_PORT: port.default(3001),
    SMTP_HOST: z.string().min(1),
    SMTP_PORT: port,
    /** `true`: TLS desde el inicio (puerto 465). Si no, STARTTLS. */
    SMTP_SECURE: z
      .enum(['true', 'false'])
      .transform((value) => value === 'true'),
    SMTP_USER: optionalText,
    SMTP_PASS: optionalText,
    /** Remitente: `Nombre <correo@dominio>` o solo el correo, en una línea. */
    MAIL_FROM: z.string().regex(/^[^\r\n]*[^\s@<]@[^\s@<>]+>?$/),
  })
  .refine((env) => !env.SMTP_USER === !env.SMTP_PASS, {
    path: ['SMTP_PASS'],
    message: 'SMTP_USER and SMTP_PASS go together',
  });

export type Env = z.infer<typeof envSchema>;

/**
 * Valida el entorno al arrancar.
 *
 * @returns las variables ya convertidas a su tipo.
 * @throws Error que nombra las variables inválidas sin incluir sus valores,
 * porque `VALKEY_URL` y `SMTP_PASS` llevan contraseñas.
 */
export function validateEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(source);
  if (result.success) return result.data;
  const problems = result.error.issues
    .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
    .join('; ');
  throw new Error(`Invalid environment: ${problems}`);
}
