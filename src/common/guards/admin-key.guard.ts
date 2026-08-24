import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { timingSafeEqual } from 'crypto';
import { Request } from 'express';
import { AuditAction } from '../../modules/audit/entities/audit-log.entity';
import { AuditService } from '../../modules/audit/audit.service';

const ADMIN_KEY_HEADER = 'x-admin-key';

/**
 * Protege el panel de administración con una key de operador (no ligada
 * a `roles`/`users`), definida en `ADMIN_PANEL_KEY`.
 *
 * - Comparación en tiempo constante (`crypto.timingSafeEqual`), nunca `===`,
 *   para evitar timing attacks sobre una credencial única compartida.
 * - Cada intento (éxito o fallo) se audita en `audit_logs` con
 *   `table_name = 'admin_panel'`.
 * - Debe combinarse con `ThrottlerGuard` (`@nestjs/throttler`) en las rutas
 *   reales del panel: al ser una credencial única y no un password por
 *   usuario, necesita rate limiting/lockout adicional.
 */
@Injectable()
export class AdminKeyGuard implements CanActivate {
  constructor(
    private readonly configService: ConfigService,
    private readonly auditService: AuditService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    const providedKey = request.headers[ADMIN_KEY_HEADER];
    const expectedKey = this.configService.get<string>('ADMIN_PANEL_KEY');

    const success =
      typeof providedKey === 'string' &&
      !!expectedKey &&
      this.safeCompare(providedKey, expectedKey);

    await this.auditService.record({
      tableName: 'admin_panel',
      recordId: request.path,
      action: AuditAction.INSERT,
      newData: {
        success,
        ip: request.ip ?? null,
        method: request.method,
      },
      userId: null,
    });

    if (!success) {
      throw new UnauthorizedException('Credencial de administración inválida.');
    }

    return true;
  }

  /**
   * Comparación en tiempo constante. `timingSafeEqual` exige buffers de
   * igual longitud; si difieren, igual se ejecuta contra un buffer dummy
   * del mismo largo que el provisto para no filtrar la diferencia de
   * longitud por un early-return más rápido.
   */
  private safeCompare(provided: string, expected: string): boolean {
    const providedBuffer = Buffer.from(provided);
    const expectedBuffer = Buffer.from(expected);

    if (providedBuffer.length !== expectedBuffer.length) {
      timingSafeEqual(providedBuffer, Buffer.alloc(providedBuffer.length));
      return false;
    }

    return timingSafeEqual(providedBuffer, expectedBuffer);
  }
}
