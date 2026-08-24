import { Module } from '@nestjs/common';

/**
 * Módulo esqueleto para la agenda/citas (vertical barbería, feature flag
 * `appointments` en `business_modules`). El diccionario de datos del
 * proyecto todavía no define el esquema de esta tabla, por lo que acá
 * no se modela ninguna entidad ni lógica todavía.
 */
@Module({})
export class AppointmentsModule {}
