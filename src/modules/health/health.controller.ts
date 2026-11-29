import { Controller, Get } from '@nestjs/common';
import {
  HealthCheck,
  HealthCheckService,
  TypeOrmHealthIndicator,
} from '@nestjs/terminus';
import { ApiTags } from '@nestjs/swagger';
import { RedisHealthIndicator } from './redis-health.indicator';

// Sin AuthGuard/AdminKeyGuard a propósito: lo consultan balanceadores de
// carga y herramientas de monitoreo externas, que no tienen sesión ni
// admin key. No expone datos sensibles — solo up/down por dependencia.
@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly typeOrm: TypeOrmHealthIndicator,
    private readonly redis: RedisHealthIndicator,
  ) {}

  @Get()
  @HealthCheck()
  check() {
    return this.health.check([
      () => this.typeOrm.pingCheck('database', { timeout: 3000 }),
      () => this.redis.pingCheck('redis', 3000),
    ]);
  }
}
