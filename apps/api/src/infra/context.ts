/** La infraestructura que los servicios del dominio piden a sus capas. */
import { Context } from 'effect';
import type { PasswordHasher } from '../modules/auth/password';
import type { BetterAuth } from '../modules/auth/better-auth';
import type { PlatformDb, TenantDb } from './database/tenant-db';
import type { Logger } from './logger/logger';
import type { EmailSender } from './queue/email-queue';

/** Pool de `erp_app`. */
export class TenantDbService extends Context.Service<
  TenantDbService,
  TenantDb
>()('@app/api/TenantDb') {}

/** Pool de `erp_platform`. */
export class PlatformDbService extends Context.Service<
  PlatformDbService,
  PlatformDb
>()('@app/api/PlatformDb') {}

/** La cola de correos. */
export class EmailSenderService extends Context.Service<
  EmailSenderService,
  EmailSender
>()('@app/api/EmailSender') {}

export class LoggerService extends Context.Service<LoggerService, Logger>()(
  '@app/api/Logger',
) {}

export class AppConfigService extends Context.Service<
  AppConfigService,
  {
    readonly appUrl: string;
    /** Origen de fotos y logos, sin barra final (`mediaUrlOf`). */
    readonly mediaUrl: string;
  }
>()('@app/api/AppConfig') {}

/** Un solo hasher por proceso: calcula su hash señuelo al crearse. */
export class PasswordHasherService extends Context.Service<
  PasswordHasherService,
  PasswordHasher
>()('@app/api/PasswordHasher') {}

/** Ingreso y sesiones: Better Auth con su base en `erp_app`. */
export class BetterAuthService extends Context.Service<
  BetterAuthService,
  BetterAuth
>()('@app/api/BetterAuth') {}
