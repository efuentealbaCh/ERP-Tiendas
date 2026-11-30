import type { RateLimitStore } from '../../http/rate-limit';
import type { ValkeyClient } from './valkey';

/**
 * Contador de ventana fija: `INCR` y, solo en el primero de la ventana,
 * `PEXPIRE … NX`. Va en un `MULTI` para que nunca quede un contador sin
 * vencimiento.
 */
export function valkeyRateLimitStore(client: ValkeyClient): RateLimitStore {
  return {
    async hit(key, windowMs) {
      const replies = await client
        .multi()
        .incr(key)
        .pexpire(key, windowMs, 'NX')
        .pttl(key)
        .exec();
      const failed = replies?.find(([error]) => error !== null);
      if (!replies || failed) {
        throw failed?.[0] ?? new Error('The Valkey transaction was discarded');
      }
      return { count: Number(replies[0]![1]), ttlMs: Number(replies[2]![1]) };
    },
  };
}
