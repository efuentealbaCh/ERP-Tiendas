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
});
