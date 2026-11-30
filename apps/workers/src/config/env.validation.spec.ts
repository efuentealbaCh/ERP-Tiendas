import { validateEnv } from './env.validation';

const valid = { NODE_ENV: 'test', VALKEY_URL: 'redis://:secret@valkey:6379' };

describe('validateEnv', () => {
  it('applies the default health port and ignores other variables', () => {
    expect(validateEnv({ ...valid, SMTP_HOST: 'x' })).toEqual({
      ...valid,
      HEALTH_PORT: 3001,
    });
  });

  it('converts HEALTH_PORT to a number', () => {
    const env = validateEnv({ ...valid, HEALTH_PORT: '4001' });
    expect(env.HEALTH_PORT).toBe(4001);
  });

  it.each([
    ['NODE_ENV', undefined],
    ['NODE_ENV', 'staging'],
    ['VALKEY_URL', undefined],
    ['VALKEY_URL', 'http://valkey:6379'],
    ['HEALTH_PORT', '0'],
    ['HEALTH_PORT', '70000'],
    ['HEALTH_PORT', 'abc'],
  ])('rejects %s = %s', (name, value) => {
    expect(() => validateEnv({ ...valid, [name]: value })).toThrow(name);
  });

  it('never includes values in the error message', () => {
    let message = '';
    try {
      validateEnv({ ...valid, VALKEY_URL: 'http://:hunter2@valkey' });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain('VALKEY_URL');
    expect(message).not.toContain('hunter2');
  });
});
