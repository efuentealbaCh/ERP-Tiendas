import { describe, expect, it } from 'bun:test';
import { createHash } from 'node:crypto';
import { captureLogger } from '../../test/support/capture-logger';
import {
  LIMITS,
  RateLimiter,
  type LimitName,
  type RateLimitStore,
} from './rate-limit';

/** Contador en memoria: la ventana solo avanza con `clock`. */
function memoryStore(clock: { now: number }) {
  const windows = new Map<string, { count: number; endsAt: number }>();
  const keys: string[] = [];
  const store: RateLimitStore & { keys: string[] } = {
    keys,
    async hit(key, windowMs) {
      keys.push(key);
      let window = windows.get(key);
      if (!window || window.endsAt <= clock.now) {
        window = { count: 0, endsAt: clock.now + windowMs };
        windows.set(key, window);
      }
      window.count += 1;
      return { count: window.count, ttlMs: window.endsAt - clock.now };
    },
  };
  return store;
}

function setup(store?: RateLimitStore, unlimited?: readonly LimitName[]) {
  const clock = { now: 1_000_000 };
  const memory = memoryStore(clock);
  const log = captureLogger();
  const limiter = new RateLimiter(store ?? memory, log.logger, {
    timeoutMs: 50,
    now: () => clock.now,
    unlimited,
  });
  return { clock, memory, log, limiter };
}

const attempt = {
  limit: 'default',
  route: 'GET /things/:id',
  by: 'ip',
  subject: '203.0.113.7',
  failClosed: false,
} as const;

describe('the approved limits', () => {
  const MINUTE = 60_000;
  const HOUR = 60 * MINUTE;

  it('match the design (section 6.5)', () => {
    expect(LIMITS).toEqual({
      default: [{ by: 'ip', max: 300, windowMs: MINUTE }],
      health: [{ by: 'ip', max: 60, windowMs: MINUTE }],
      login: [
        { by: 'ip', max: 30, windowMs: 15 * MINUTE },
        { by: 'email', max: 10, windowMs: 15 * MINUTE },
      ],
      refresh: [{ by: 'ip', max: 60, windowMs: MINUTE }],
      password: [
        { by: 'ip', max: 300, windowMs: MINUTE },
        { by: 'user', max: 5, windowMs: 15 * MINUTE },
      ],
      reset: [
        { by: 'ip', max: 10, windowMs: HOUR },
        { by: 'email', max: 3, windowMs: HOUR },
      ],
      token: [{ by: 'ip', max: 20, windowMs: 15 * MINUTE }],
      invitations: [
        { by: 'ip', max: 300, windowMs: MINUTE },
        { by: 'business', max: 30, windowMs: HOUR, shared: true },
      ],
      pin: [
        { by: 'ip', max: 300, windowMs: MINUTE },
        { by: 'user', max: 5, windowMs: 15 * MINUTE },
      ],
      photos: [
        { by: 'ip', max: 300, windowMs: MINUTE },
        { by: 'user', max: 30, windowMs: 15 * MINUTE },
        { by: 'business', max: 120, windowMs: HOUR, shared: true },
      ],
      cashier: [
        { by: 'ip', max: 300, windowMs: MINUTE },
        { by: 'session', max: 20, windowMs: 15 * MINUTE },
      ],
    });
  });
});

describe('RateLimiter', () => {
  it('lets 300 requests through and blocks until the window ends', async () => {
    const { limiter, clock } = setup();
    for (let i = 0; i < 300; i++) {
      await expect(limiter.check(attempt)).resolves.toBeNull();
    }
    clock.now += 20_500;

    await expect(limiter.check(attempt)).resolves.toEqual({
      retryAfterSeconds: 40,
    });
    clock.now += 39_500;
    await expect(limiter.check(attempt)).resolves.toBeNull();
  });

  it('counts the default limit per route and address', async () => {
    const { limiter, memory } = setup();
    await limiter.check(attempt);
    await limiter.check({ ...attempt, route: 'GET /other' });

    expect(memory.keys).toEqual([
      'throttle:default:GET /things/:id:ip:203.0.113.7',
      'throttle:default:GET /other:ip:203.0.113.7',
    ]);
  });

  it('shares the invitation limit of a business between its routes', async () => {
    const { limiter } = setup();
    const send = (route: string, business = 'a') =>
      limiter.check({
        ...attempt,
        limit: 'invitations',
        route,
        by: 'business',
        subject: business,
      });
    for (let i = 0; i < 30; i++) {
      await expect(send(i % 2 ? 'POST /create' : 'POST /resend')).resolves.toBe(
        null,
      );
    }

    await expect(send('POST /create')).resolves.toMatchObject({
      retryAfterSeconds: 3600,
    });
    await expect(send('POST /create', 'b')).resolves.toBeNull();
  });

  it('never puts an email in a key', async () => {
    const { limiter, memory } = setup();
    await limiter.check({
      ...attempt,
      limit: 'login',
      route: 'POST /auth/login',
      by: 'email',
      subject: 'duena@ejemplo.cl',
    });

    const digest = createHash('sha256')
      .update('duena@ejemplo.cl')
      .digest('hex');
    expect(memory.keys).toEqual([
      `throttle:login:POST /auth/login:email:${digest}`,
    ]);
  });

  it('skips only the limits turned off for development', async () => {
    const { limiter, memory } = setup(undefined, ['login']);

    await limiter.check({ ...attempt, limit: 'login' });
    expect(memory.keys).toEqual([]);
    await limiter.check({ ...attempt, limit: 'token' });
    expect(memory.keys).toHaveLength(1);
  });

  it('ignores a kind of rule the limit does not have', async () => {
    const { limiter, memory } = setup();

    await expect(limiter.check({ ...attempt, by: 'user' })).resolves.toBeNull();
    expect(memory.keys).toEqual([]);
  });

  describe.each<[string, RateLimitStore]>([
    ['fails', { hit: () => Promise.reject(new Error('refused')) }],
    ['does not answer', { hit: () => new Promise(() => undefined) }],
  ])('when the store %s', (_case, store) => {
    it('fails closed on the routes that require it', async () => {
      const { limiter } = setup(store);

      await expect(
        limiter.check({ ...attempt, failClosed: true }),
      ).rejects.toMatchObject({
        statusCode: 503,
        code: 'SERVICE_UNAVAILABLE',
      });
    });

    it('lets the rest through, warning at most once a minute', async () => {
      const { limiter, log, clock } = setup(store);
      for (let i = 0; i < 3; i++) {
        await expect(limiter.check(attempt)).resolves.toBeNull();
      }
      expect(log.entries()).toEqual([
        expect.objectContaining({ level: 'warn' }),
      ]);

      clock.now += 60_000;
      await limiter.check(attempt);
      expect(log.entries()).toHaveLength(2);
      expect(log.output()).not.toContain(attempt.subject);
    });
  });
});
