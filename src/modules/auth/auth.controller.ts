import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { randomBytes } from 'crypto';
import { Request, Response } from 'express';
import { AuthGuard } from '../../common/guards/auth.guard';
import { CsrfGuard } from '../../common/guards/csrf.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import {
  ACCESS_TOKEN_COOKIE,
  CSRF_COOKIE,
  csrfCookieOptions,
  httpOnlyCookieOptions,
  REFRESH_TOKEN_COOKIE,
} from './auth.constants';
import { AuthService, AuthTokens } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { AccessTokenPayload } from './types/access-token-payload.interface';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  /**
   * Rate limiting propio y más estricto que el default global (regla de
   * negocio 7, mismo criterio que `AdminController`): el login es el
   * blanco natural de fuerza bruta. `ThrottlerGuard` primero, igual que en
   * el panel admin — así un intento fallido también cuenta contra el
   * límite antes de gastar tiempo validando credenciales.
   */
  @Post('login')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  async login(
    @Body() dto: LoginDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const tokens = await this.authService.login(dto.username, dto.password);
    this.setAuthCookies(res, tokens);
    return this.sanitize(tokens);
  }

  /**
   * Sin `AuthGuard`: un refresh legítimo ocurre justo cuando el access
   * token ya expiró, así que exigirlo acá rompería el caso de uso normal.
   * Sí lleva `CsrfGuard` — sigue siendo una mutación disparada por una
   * cookie que el navegador manda solo, el mismo vector que `AuthGuard`
   * protege en el resto de las rutas (ver `common/utils/csrf.util.ts`).
   */
  @Post('refresh')
  @UseGuards(CsrfGuard)
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const refreshToken = this.extractRefreshToken(req);
    const tokens = await this.authService.refresh(refreshToken);
    this.setAuthCookies(res, tokens);
    return this.sanitize(tokens);
  }

  /**
   * Mismo criterio que `refresh`: sin `AuthGuard` (el access token puede
   * estar expirado), pero con `CsrfGuard` porque igual es una mutación
   * disparada por cookie. Si no hay refresh cookie, no revoca nada — igual
   * limpia cookies y devuelve éxito (logout nunca informa si había o no
   * una sesión).
   */
  @Post('logout')
  @UseGuards(CsrfGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    const refreshToken = req.cookies?.[REFRESH_TOKEN_COOKIE] as
      string | undefined;
    if (refreshToken) {
      await this.authService.logout(refreshToken);
    }
    res.clearCookie(ACCESS_TOKEN_COOKIE, httpOnlyCookieOptions);
    res.clearCookie(REFRESH_TOKEN_COOKIE, httpOnlyCookieOptions);
    res.clearCookie(CSRF_COOKIE, csrfCookieOptions);
  }

  /** Identidad del usuario logueado, leída del access token — sin round-trip a BD. */
  @Get('me')
  @UseGuards(AuthGuard)
  me(@CurrentUser() user: AccessTokenPayload) {
    return user;
  }

  private extractRefreshToken(req: Request): string {
    const token = req.cookies?.[REFRESH_TOKEN_COOKIE] as string | undefined;
    if (!token) {
      // `AuthService.refresh` ya valida token inválido/expirado con el
      // mismo mensaje genérico — reusar esa ruta en vez de duplicar el 401
      // acá (un refresh_token vacío es indistinguible de uno inválido).
      return '';
    }
    return token;
  }

  private setAuthCookies(res: Response, tokens: AuthTokens): void {
    res.cookie(ACCESS_TOKEN_COOKIE, tokens.accessToken, httpOnlyCookieOptions);
    res.cookie(
      REFRESH_TOKEN_COOKIE,
      tokens.refreshToken,
      httpOnlyCookieOptions,
    );
    // Token de doble-submit para CSRF (ver auth.constants.ts) — se
    // regenera en cada login/refresh, no hace falta que sea estable.
    res.cookie(CSRF_COOKIE, randomBytes(32).toString('hex'), csrfCookieOptions);
  }

  /** Nunca devolver el `passwordHash` ni los tokens en el body — los tokens
   * viajan solo por cookie httpOnly, exponerlos también en JSON anularía
   * el propósito de usar httpOnly (quedarían leíbles por JS del frontend). */
  private sanitize(tokens: AuthTokens) {
    const { id, username, role } = tokens.user;
    return { id, username, role: { id: role.id, name: role.name } };
  }
}
