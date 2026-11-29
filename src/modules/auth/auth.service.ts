import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import { randomBytes, createHash } from 'crypto';
import { IsNull, Repository } from 'typeorm';
import { User } from '../users/entities/user.entity';
import { UsersService } from '../users/users.service';
import { RefreshToken } from './entities/refresh-token.entity';
import { AccessTokenPayload } from './types/access-token-payload.interface';

// Mismo mensaje genérico para "usuario no existe", "usuario inactivo" y
// "password incorrecto" — distinguirlos permitiría a un atacante enumerar
// usernames válidos probando cuál devuelve un error distinto (A07 OWASP).
const INVALID_CREDENTIALS_MESSAGE = 'Usuario o contraseña incorrectos.';
const SESSION_REUSE_MESSAGE =
  'Tu sesión fue invalidada por seguridad. Volvé a iniciar sesión.';

// 512 bits de entropía — un refresh token es un secreto de alto valor
// (vive semanas, no minutos como el access token), generoso a propósito.
const REFRESH_TOKEN_BYTES = 64;

export interface AuthTokens {
  user: User;
  accessToken: string;
  refreshToken: string;
}

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(RefreshToken)
    private readonly refreshTokensRepository: Repository<RefreshToken>,
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {}

  async login(username: string, password: string): Promise<AuthTokens> {
    const user = await this.usersService.findByUsername(username);

    // `!user.active` se chequea acá, no solo al emitir el access token:
    // un usuario recién desactivado no debe poder iniciar una sesión nueva.
    if (!user || !user.active) {
      throw new UnauthorizedException(INVALID_CREDENTIALS_MESSAGE);
    }

    const passwordValid = await bcrypt.compare(password, user.passwordHash);
    if (!passwordValid) {
      throw new UnauthorizedException(INVALID_CREDENTIALS_MESSAGE);
    }

    const { plain: refreshToken } = await this.issueRefreshToken(user.id);
    return {
      user,
      accessToken: this.signAccessToken(user),
      refreshToken,
    };
  }

  /**
   * Rota el refresh token: revoca el usado y emite uno nuevo, dentro de la
   * misma operación. Si el token presentado ya estaba revocado, se
   * interpreta como reuso (posible robo) y se invalidan todas las sesiones
   * activas del usuario — no solo la de este token.
   */
  async refresh(refreshTokenPlain: string): Promise<AuthTokens> {
    const tokenHash = this.hashToken(refreshTokenPlain);
    const record = await this.refreshTokensRepository.findOne({
      where: { tokenHash },
      relations: ['user', 'user.role'],
    });

    if (!record) {
      throw new UnauthorizedException(INVALID_CREDENTIALS_MESSAGE);
    }

    if (record.revokedAt) {
      await this.revokeAllForUser(record.userId);
      throw new UnauthorizedException(SESSION_REUSE_MESSAGE);
    }

    if (record.expiresAt.getTime() < Date.now() || !record.user.active) {
      throw new UnauthorizedException(INVALID_CREDENTIALS_MESSAGE);
    }

    const { plain: newRefreshToken, entity: newRecord } =
      await this.issueRefreshToken(record.userId);
    record.revokedAt = new Date();
    record.replacedByTokenId = newRecord.id;
    await this.refreshTokensRepository.save(record);

    return {
      user: record.user,
      accessToken: this.signAccessToken(record.user),
      refreshToken: newRefreshToken,
    };
  }

  /**
   * Revoca el refresh token presentado. Siempre "tiene éxito" desde la
   * perspectiva del caller (no distingue "no existía" de "ya estaba
   * revocado") — un logout nunca debería filtrar esa información ni fallar
   * de forma visible si el token ya venía inválido.
   */
  async logout(refreshTokenPlain: string): Promise<void> {
    const tokenHash = this.hashToken(refreshTokenPlain);
    await this.refreshTokensRepository.update(
      { tokenHash, revokedAt: IsNull() },
      { revokedAt: new Date() },
    );
  }

  async verifyAccessToken(token: string): Promise<AccessTokenPayload> {
    return this.jwtService.verifyAsync<AccessTokenPayload>(token);
  }

  private signAccessToken(user: User): string {
    const payload: AccessTokenPayload = {
      sub: user.id,
      username: user.username,
      role: user.role.name,
    };
    return this.jwtService.sign(payload);
  }

  private async issueRefreshToken(
    userId: string,
  ): Promise<{ plain: string; entity: RefreshToken }> {
    const plain = randomBytes(REFRESH_TOKEN_BYTES).toString('hex');
    const refreshDays = this.configService.get<number>(
      'JWT_REFRESH_EXPIRES_DAYS',
      7,
    );
    const expiresAt = new Date(Date.now() + refreshDays * 24 * 60 * 60 * 1000);

    const entity = this.refreshTokensRepository.create({
      userId,
      tokenHash: this.hashToken(plain),
      expiresAt,
    });
    // Usar el valor que devuelve `save()`, no `entity` a secas: es lo que
    // trae el `id` generado por la BD. TypeORM también muta `entity` en el
    // mismo lugar, pero apoyarse en esa mutación implícita es más frágil
    // que tomar el valor que la propia llamada devuelve.
    const saved = await this.refreshTokensRepository.save(entity);

    return { plain, entity: saved };
  }

  private async revokeAllForUser(userId: string): Promise<void> {
    await this.refreshTokensRepository.update(
      { userId, revokedAt: IsNull() },
      { revokedAt: new Date() },
    );
  }

  /**
   * SHA-256 alcanza acá: el refresh token ya es un valor aleatorio de alta
   * entropía (`REFRESH_TOKEN_BYTES`), no una contraseña elegida por una
   * persona — no hace falta una función lenta tipo bcrypt para resistir
   * fuerza bruta, solo evitar guardar el secreto en texto plano.
   */
  private hashToken(plain: string): string {
    return createHash('sha256').update(plain).digest('hex');
  }
}
