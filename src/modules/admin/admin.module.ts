import { Module } from '@nestjs/common';
import { AdminController } from './admin.controller';

/**
 * Panel de administración. `AdminController` usa `AdminKeyGuard` y
 * `BusinessConfigService`, y `AdminKeyGuard` a su vez usa `AuditService`
 * — ninguno de los tres necesita listarse en `providers`/`imports` acá:
 * `BusinessConfigModule` y `AuditModule` son `@Global()`, y una clase
 * pasada directo a `@UseGuards()` se resuelve vía DI sin necesidad de
 * registrarla como provider explícito.
 */
@Module({
  controllers: [AdminController],
})
export class AdminModule {}
