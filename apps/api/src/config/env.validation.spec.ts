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
};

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
      LOG_LEVEL: 'info',
      API_PORT: 3000,
    });
  });

  it('treats empty optional variables as missing', () => {
    const env = parseApiEnv({ ...valid, LOG_LEVEL: '', API_PORT: '' });
    expect(env.LOG_LEVEL).toBe('info');
    expect(env.API_PORT).toBe(3000);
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
      'DATABASE_URL',
      'DATABASE_URL_PLATFORM',
      'LOG_LEVEL',
      'NODE_ENV',
      'VALKEY_URL',
    ]);
  });

  it('names every missing variable', () => {
    const message = errorMessage(() => parseApiEnv({}));
    expect(message).toContain('NODE_ENV');
    expect(message).toContain('DATABASE_URL: es obligatoria');
    expect(message).toContain('DATABASE_URL_PLATFORM: es obligatoria');
    expect(message).toContain('VALKEY_URL: es obligatoria');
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
