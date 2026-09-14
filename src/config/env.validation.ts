import * as Joi from 'joi';

/**
 * Schema de validación de variables de entorno. `@nestjs/config` corta el
 * bootstrap si alguna variable requerida falta o tiene un tipo inválido —
 * preferible a que la app arranque "a medias" y falle recién al primer
 * request que necesite Postgres/Redis/el panel de admin.
 */
export const envValidationSchema = Joi.object({
  NODE_ENV: Joi.string()
    .valid('development', 'production', 'test')
    .default('development'),
  PORT: Joi.number().port().default(3000),

  DB_HOST: Joi.string().required(),
  DB_PORT: Joi.number().port().default(5432),
  DB_USERNAME: Joi.string().required(),
  DB_PASSWORD: Joi.string().allow('').required(),
  DB_NAME: Joi.string().required(),

  REDIS_HOST: Joi.string().required(),
  REDIS_PORT: Joi.number().port().default(6379),

  // Sin default a propósito: nunca debe arrancar con una key de admin vacía.
  ADMIN_PANEL_KEY: Joi.string().min(16).required(),

  // Origen permitido para CORS — el puerto por defecto de Vite en dev.
  FRONTEND_URL: Joi.string().uri().default('http://localhost:5173'),

  // Secreto para firmar el access token JWT — sin default a propósito,
  // mismo criterio que ADMIN_PANEL_KEY (nunca arrancar con uno vacío/débil).
  // 32+ caracteres para tener margen razonable de entropía (HS256).
  JWT_ACCESS_SECRET: Joi.string().min(32).required(),
  JWT_ACCESS_EXPIRES_IN: Joi.string().default('15m'),
  // Vida del refresh token en días (no en el mismo formato que el access
  // token porque también se usa para calcular `expires_at` en la tabla
  // `refresh_tokens`, donde conviene un número, no un string tipo "7d").
  JWT_REFRESH_EXPIRES_DAYS: Joi.number().integer().positive().default(7),
});
