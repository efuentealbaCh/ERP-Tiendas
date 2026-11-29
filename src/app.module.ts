import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { envValidationSchema } from './config/env.validation';
import { loggerModuleOptions } from './config/logger.config';
import { AdminModule } from './modules/admin/admin.module';
import { AppointmentsModule } from './modules/appointments/appointments.module';
import { AuditModule } from './modules/audit/audit.module';
import { AuthModule } from './modules/auth/auth.module';
import { BusinessConfigModule } from './modules/business-config/business-config.module';
import { CashRegisterModule } from './modules/cash-register/cash-register.module';
import { CategoriesModule } from './modules/categories/categories.module';
import { ClientsModule } from './modules/clients/clients.module';
import { HealthModule } from './modules/health/health.module';
import { InventoryModule } from './modules/inventory/inventory.module';
import { ProductsModule } from './modules/products/products.module';
import { PurchasesModule } from './modules/purchases/purchases.module';
import { SaleReturnsModule } from './modules/sale-returns/sale-returns.module';
import { SalesModule } from './modules/sales/sales.module';
import { UsersModule } from './modules/users/users.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validationSchema: envValidationSchema,
    }),
    // Logging estructurado (JSON) — reemplaza los logs de consola por
    // defecto de Nest. Ver `logger.config.ts` para el detalle de redacción
    // y formato (pretty en dev, JSON crudo en producción).
    LoggerModule.forRoot(loggerModuleOptions),
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        type: 'postgres',
        host: configService.get<string>('DB_HOST'),
        port: configService.get<number>('DB_PORT'),
        username: configService.get<string>('DB_USERNAME'),
        password: configService.get<string>('DB_PASSWORD'),
        database: configService.get<string>('DB_NAME'),
        autoLoadEntities: true,
        // El esquema se gestiona exclusivamente vía migraciones (ver
        // src/config/data-source.ts) — nunca auto-sincronizado.
        synchronize: false,
      }),
    }),
    // No se aplica global (sin APP_GUARD): la regla de negocio 7 pide
    // rate limiting puntual en el panel de administración, no en toda la
    // API — un límite global mal calibrado frenaría tráfico normal del
    // POS. `ThrottlerGuard` se aplica explícitamente en `AdminController`.
    ThrottlerModule.forRoot([
      {
        name: 'default',
        ttl: 60000,
        limit: 10,
      },
    ]),
    // Módulos globales (@Global): AuditService y BusinessConfigService
    // quedan disponibles para guards de common/ sin imports puntuales.
    AuditModule,
    BusinessConfigModule,
    HealthModule,
    // Módulos núcleo (siempre activos, ver CLAUDE.md).
    UsersModule,
    ClientsModule,
    CategoriesModule,
    ProductsModule,
    InventoryModule,
    SalesModule,
    SaleReturnsModule,
    CashRegisterModule,
    // Módulos de vertical (existen siempre en código/schema, se activan
    // vía business_modules — ModuleEnabledGuard se aplica a nivel de ruta,
    // no acá).
    AppointmentsModule,
    PurchasesModule,
    // Módulos de plataforma.
    AuthModule,
    AdminModule,
  ],
})
export class AppModule {}
