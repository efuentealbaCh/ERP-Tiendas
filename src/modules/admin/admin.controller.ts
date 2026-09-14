import { Body, Controller, Get, Param, Patch, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { AdminKeyGuard } from '../../common/guards/admin-key.guard';
import { BusinessConfigService } from '../business-config/business-config.service';
import { UpdateBusinessModuleDto } from '../business-config/dto/update-business-module.dto';
import { UpdateBusinessProfileDto } from '../business-config/dto/update-business-profile.dto';

/**
 * Todas las rutas exigen la key de operador (`AdminKeyGuard`) + rate
 * limiting reforzado (regla de negocio 7) — es una credencial única
 * compartida, no un password por usuario, así que necesita más
 * protección contra fuerza bruta que el resto de la API.
 *
 * Orden de guards importante: `ThrottlerGuard` va primero. Si
 * `AdminKeyGuard` estuviera primero, un intento con key incorrecta
 * cortaría la cadena ahí mismo y `ThrottlerGuard` nunca se ejecutaría —
 * un atacante podría probar keys sin límite.
 */
@ApiTags('admin')
@UseGuards(ThrottlerGuard, AdminKeyGuard)
@Throttle({ default: { limit: 5, ttl: 60000 } })
@Controller('admin')
export class AdminController {
  constructor(private readonly businessConfigService: BusinessConfigService) {}

  @Get('business-modules')
  findAllModules() {
    return this.businessConfigService.findAllModules();
  }

  @Patch('business-modules/:moduleKey')
  setModuleEnabled(
    @Param('moduleKey') moduleKey: string,
    @Body() dto: UpdateBusinessModuleDto,
  ) {
    return this.businessConfigService.setModuleEnabled(moduleKey, dto);
  }

  @Get('business-profile')
  getProfile() {
    return this.businessConfigService.getProfile();
  }

  @Patch('business-profile')
  updateProfile(@Body() dto: UpdateBusinessProfileDto) {
    return this.businessConfigService.updateProfile(dto);
  }
}
