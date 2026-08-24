import { Module } from '@nestjs/common';

/**
 * Módulo esqueleto del panel de administración. Sus rutas futuras deben
 * protegerse con `AdminKeyGuard` (common/guards) + `@nestjs/throttler`.
 * Sin controllers todavía: alcance limitado a `business_modules` y
 * configuración general del negocio, a implementar en otra iteración.
 */
@Module({})
export class AdminModule {}
