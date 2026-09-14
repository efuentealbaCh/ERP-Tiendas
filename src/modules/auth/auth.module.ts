import { Global, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UsersModule } from '../users/users.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { RefreshToken } from './entities/refresh-token.entity';

/**
 * Módulo global: `AuthService` lo consume `AuthGuard` (`common/guards/`),
 * que no pertenece a ningún módulo de dominio y necesita poder verificar
 * el access token desde cualquier controller sin un import puntual por
 * módulo — mismo criterio que `AuditModule`/`BusinessConfigModule`.
 */
@Global()
@Module({
  imports: [
    TypeOrmModule.forFeature([RefreshToken]),
    UsersModule,
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        secret: configService.get<string>('JWT_ACCESS_SECRET'),
        signOptions: {
          // Cast acotado: `JWT_ACCESS_EXPIRES_IN` es un string libre validado
          // por Joi (env.validation.ts) con formato tipo "15m"/"1h" — @nestjs/jwt
          // tipa `expiresIn` con el literal branded de la librería `ms`, que un
          // `string` genérico no satisface estructuralmente aunque el valor en
          // runtime sea válido.
          expiresIn: configService.get<string>(
            'JWT_ACCESS_EXPIRES_IN',
            '15m',
          ) as `${number}${'s' | 'm' | 'h' | 'd'}`,
        },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService],
  exports: [AuthService],
})
export class AuthModule {}
