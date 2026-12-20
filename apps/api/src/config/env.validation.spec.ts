import { describe, expect, it } from 'bun:test';
import {
  EnvValidationError,
  parseApiEnv,
  parseMigrationsEnv,
} from './env.validation';

const valid = {
  NODE_ENV: 'test',
  DATABASE_URL: 'postgresql://erp_app:app-secret@localhost:5432/erp',
  DATABASE_URL_PLATFORM:
    'postgresql://erp_platform:platform-secret@localhost:5432/erp',
  VALKEY_URL: 'redis://:valkey-secret@localhost:6379',
  APP_URL: 'http://localhost:3100',
  BETTER_AUTH_SECRET: 'jwt-secret-of-at-least-32-characters',
  S3_ENDPOINT: 'http://garage:3900',
  S3_REGION: 'garage',
  S3_MEDIA_BUCKET: 'erp-media',
  S3_MEDIA_ACCESS_KEY_ID: 'GK0123456789abcdef01234567',
  S3_MEDIA_SECRET_ACCESS_KEY: 'media-secret',
};

const S3_VARIABLES = [
  'S3_ENDPOINT',
  'S3_REGION',
  'S3_MEDIA_BUCKET',
  'S3_MEDIA_ACCESS_KEY_ID',
  'S3_MEDIA_SECRET_ACCESS_KEY',
];

function errorMessage(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(EnvValidationError);
    return (error as Error).message;
  }
  throw new Error('Expected an EnvValidationError');
}

describe('parseApiEnv', () => {
  it('applies the defaults', () => {
    expect(parseApiEnv(valid)).toEqual({
      ...valid,
      NODE_ENV: 'test',
      LOG_LEVEL: 'info',
      API_PORT: 3000,
    });
  });

  it('treats empty optional variables as missing', () => {
    const env = parseApiEnv({ ...valid, LOG_LEVEL: '', API_PORT: '' });
    expect(env.LOG_LEVEL).toBe('info');
    expect(env.API_PORT).toBe(3000);
  });

  it.each([
    ['http://localhost:3100/', 'http://localhost:3100'],
    ['https://erp.example.com', 'https://erp.example.com'],
    ['https://ERP.example.com:443', 'https://erp.example.com'],
  ])('reads APP_URL=%s as the origin %s', (url, origin) => {
    expect(parseApiEnv({ ...valid, APP_URL: url }).APP_URL).toBe(origin);
  });

  it.each([
    ['a path', 'https://erp.example.com/app'],
    ['a query', 'https://erp.example.com/?a=1'],
    ['a fragment', 'https://erp.example.com/#a'],
    ['credentials', 'https://user:s3cret@erp.example.com'],
    ['another protocol', 'ftp://erp.example.com'],
    ['not a URL', 'erp.example.com'],
  ])('rejects APP_URL with %s', (_case, url) => {
    const message = errorMessage(() => parseApiEnv({ ...valid, APP_URL: url }));
    expect(message).toContain('APP_URL');
    expect(message).not.toContain('s3cret');
  });

  it('requires a JWT secret of at least 32 characters', () => {
    const message = errorMessage(() =>
      parseApiEnv({ ...valid, BETTER_AUTH_SECRET: 's3cret'.padEnd(31, 'x') }),
    );
    expect(message).toContain('BETTER_AUTH_SECRET');
    expect(message).not.toContain('s3cret');
    expect(
      parseApiEnv({ ...valid, BETTER_AUTH_SECRET: 'x'.repeat(32) }),
    ).toBeDefined();
  });

  it('reads the port as a number', () => {
    expect(parseApiEnv({ ...valid, API_PORT: '3050' }).API_PORT).toBe(3050);
  });

  it('neither requires nor returns the erp_owner credential', () => {
    const env = parseApiEnv({
      ...valid,
      DATABASE_URL_MIGRATIONS: 'postgresql://erp_owner:owner@localhost/erp',
      ERP_OWNER_PASSWORD: 'owner',
    });
    expect(Object.keys(env).sort()).toEqual([
      'API_PORT',
      'APP_URL',
      'BETTER_AUTH_SECRET',
      'DATABASE_URL',
      'DATABASE_URL_PLATFORM',
      'LOG_LEVEL',
      'NODE_ENV',
      'S3_ENDPOINT',
      'S3_MEDIA_ACCESS_KEY_ID',
      'S3_MEDIA_BUCKET',
      'S3_MEDIA_SECRET_ACCESS_KEY',
      'S3_REGION',
      'VALKEY_URL',
    ]);
  });

  it.each(S3_VARIABLES)('does not start without %s, and names it', (name) => {
    for (const value of [undefined, '']) {
      const message = errorMessage(() =>
        parseApiEnv({ ...valid, [name]: value }),
      );
      expect(message).toContain(`${name}:`);
      expect(message).not.toContain('media-secret');
    }
  });

  it.each([
    ['credentials', 'http://user:clave-privada@garage:3900'],
    ['another protocol', 's3://clave-privada'],
    ['not a URL', 'clave-privada'],
  ])('rejects S3_ENDPOINT with %s without printing it', (_case, url) => {
    const message = errorMessage(() =>
      parseApiEnv({ ...valid, S3_ENDPOINT: url }),
    );
    expect(message).toContain('S3_ENDPOINT');
    expect(message).not.toContain('clave-privada');
  });

  it('does not take the key that can also reach the private bucket', () => {
    const env = parseApiEnv({
      ...valid,
      S3_ACCESS_KEY_ID: 'GKshared',
      S3_SECRET_ACCESS_KEY: 'shared-secret',
      S3_BUCKET: 'erp-private',
    });
    expect(JSON.stringify(env)).not.toMatch(/shared|erp-private/);
  });

  it('accepts MEDIA_PUBLIC_URL in development, as an origin', () => {
    const env = parseApiEnv({
      ...valid,
      NODE_ENV: 'development',
      MEDIA_PUBLIC_URL: 'http://erp-media.web.garage.localhost:3902/',
    });
    expect(env.MEDIA_PUBLIC_URL).toBe(
      'http://erp-media.web.garage.localhost:3902',
    );
  });

  it.each(['production', 'test'])(
    'rejects MEDIA_PUBLIC_URL with NODE_ENV=%s',
    (NODE_ENV) => {
      const message = errorMessage(() =>
        parseApiEnv({
          ...valid,
          NODE_ENV,
          MEDIA_PUBLIC_URL: 'http://media.localhost',
        }),
      );
      expect(message).toContain(
        'MEDIA_PUBLIC_URL: solo se admite con NODE_ENV=development',
      );
    },
  );

  it('treats an empty MEDIA_PUBLIC_URL as missing', () => {
    expect(
      parseApiEnv({ ...valid, NODE_ENV: 'production', MEDIA_PUBLIC_URL: '' })
        .MEDIA_PUBLIC_URL,
    ).toBeUndefined();
  });

  it('names every missing variable', () => {
    const message = errorMessage(() => parseApiEnv({}));
    expect(message).toContain('NODE_ENV');
    expect(message).toContain('DATABASE_URL: es obligatoria');
    expect(message).toContain('DATABASE_URL_PLATFORM: es obligatoria');
    expect(message).toContain('VALKEY_URL: es obligatoria');
    expect(message).toContain('APP_URL: es obligatoria');
    expect(message).toContain('BETTER_AUTH_SECRET: es obligatoria');
    expect(message).not.toContain('DATABASE_URL_MIGRATIONS');
  });

  it.each([
    ['another role', 'postgresql://erp_owner:s3cret@localhost/erp'],
    ['the superuser', 'postgresql://postgres:s3cret@localhost/erp'],
    ['a user override', 'postgresql://erp_app:s3cret@localhost/erp?user=x'],
    ['another protocol', 'mysql://erp_app:s3cret@localhost/erp'],
    ['not a URL', 's3cret'],
  ])('rejects DATABASE_URL with %s without printing it', (_case, url) => {
    const message = errorMessage(() =>
      parseApiEnv({ ...valid, DATABASE_URL: url }),
    );
    expect(message).toContain('DATABASE_URL');
    expect(message).not.toContain('s3cret');
  });

  it.each([
    ['the application role', 'postgresql://erp_app:s3cret@localhost/erp'],
    ['the owner', 'postgresql://erp_owner:s3cret@localhost/erp'],
    ['the superuser', 'postgresql://postgres:s3cret@localhost/erp'],
    ['a user override', 'postgresql://erp_platform:s3cret@h/erp?user=x'],
  ])(
    'rejects DATABASE_URL_PLATFORM with %s without printing it',
    (_case, url) => {
      const message = errorMessage(() =>
        parseApiEnv({ ...valid, DATABASE_URL_PLATFORM: url }),
      );
      expect(message).toContain(
        'DATABASE_URL_PLATFORM: debe ser una URL postgresql:// con el usuario erp_platform',
      );
      expect(message).not.toContain('s3cret');
    },
  );

  it.each([
    ['NODE_ENV', 'staging-s3cret'],
    ['LOG_LEVEL', 's3cret'],
    ['API_PORT', '0'],
    ['API_PORT', '70000'],
    ['API_PORT', 's3cret'],
    ['VALKEY_URL', 'http://:s3cret@localhost'],
    ['VALKEY_URL', 's3cret'],
  ])('rejects %s=%s without printing it', (name, value) => {
    const message = errorMessage(() =>
      parseApiEnv({ ...valid, [name]: value }),
    );
    expect(message).toContain(name);
    expect(message).not.toContain('s3cret');
  });
});

describe('parseMigrationsEnv', () => {
  it('only needs the erp_owner URL', () => {
    const url = 'postgres://erp_owner:owner@localhost:5432/erp';
    expect(parseMigrationsEnv({ DATABASE_URL_MIGRATIONS: url })).toEqual({
      DATABASE_URL_MIGRATIONS: url,
      LOG_LEVEL: 'info',
    });
  });

  it('rejects the application role', () => {
    const message = errorMessage(() =>
      parseMigrationsEnv({ DATABASE_URL_MIGRATIONS: valid.DATABASE_URL }),
    );
    expect(message).toContain('erp_owner');
    expect(message).not.toContain('app-secret');
  });
});
