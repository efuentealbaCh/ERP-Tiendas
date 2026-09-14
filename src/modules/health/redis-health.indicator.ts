import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  HealthIndicatorResult,
  HealthIndicatorService,
} from '@nestjs/terminus';
import { createClient } from '@keyv/redis';

/**
 * Indicador de salud custom para Redis — Terminus no trae uno propio (a
 * diferencia de Postgres vía `TypeOrmHealthIndicator`). Conecta, hace
 * `PING` y desconecta en cada chequeo: no hay una conexión Redis
 * persistente en el resto de la app todavía (`@keyv/redis`/`cache-manager`
 * están instalados pero sin wiring real — ver ROADMAP), así que no tiene
 * sentido mantener un cliente vivo solo para esto.
 */
@Injectable()
export class RedisHealthIndicator {
  constructor(
    private readonly healthIndicatorService: HealthIndicatorService,
    private readonly configService: ConfigService,
  ) {}

  async pingCheck<Key extends string>(
    key: Key,
    timeoutMs = 3000,
  ): Promise<HealthIndicatorResult<Key>> {
    const indicator = this.healthIndicatorService.check(key);

    try {
      await this.withTimeout(this.ping(), timeoutMs);
      return indicator.up();
    } catch (error) {
      return indicator.down({ message: (error as Error).message });
    }
  }

  private async ping(): Promise<void> {
    const client = createClient({
      socket: {
        host: this.configService.get<string>('REDIS_HOST'),
        port: this.configService.get<number>('REDIS_PORT'),
      },
    });

    try {
      await client.connect();
      await client.ping();
    } finally {
      // `.quit()` intenta un cierre prolijo; si la conexión ya está rota
      // (el motivo más probable de que este check falle) no debe tapar
      // el error real del `ping()` con uno del cierre.
      await client.quit().catch(() => undefined);
    }
  }

  private withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error(`timeout of ${ms}ms exceeded`)),
        ms,
      );
      promise.then(
        (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        (error: unknown) => {
          clearTimeout(timer);
          reject(error instanceof Error ? error : new Error(String(error)));
        },
      );
    });
  }
}
