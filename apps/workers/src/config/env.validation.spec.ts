import { describe, expect, it } from 'bun:test';
import { validateEnv } from './env.validation';

const valid = {
  NODE_ENV: 'test',
  VALKEY_URL: 'redis://:secret@valkey:6379',
  SMTP_HOST: 'mailpit',
  SMTP_PORT: '1025',
  SMTP_SECURE: 'false',
  MAIL_FROM: 'ERP-Tiendas <no-responder@example.com>',
};

describe('validateEnv', () => {
  it('applies the default health port and ignores other variables', () => {
    expect(validateEnv({ ...valid, S3_BUCKET: 'x' })).toEqual({
      ...valid,
      NODE_ENV: 'test',
      SMTP_PORT: 1025,
      SMTP_SECURE: false,
      HEALTH_PORT: 3001,
    });
  });

  it('treats empty credentials as missing', () => {
    const env = validateEnv({ ...valid, SMTP_USER: '', SMTP_PASS: '' });
    expect(env.SMTP_USER).toBeUndefined();
    expect(env.SMTP_PASS).toBeUndefined();
  });

  it('reads the credentials and a TLS connection', () => {
    expect(
      validateEnv({
        ...valid,
        SMTP_SECURE: 'true',
        SMTP_USER: 'user',
        SMTP_PASS: 'pass',
      }),
    ).toMatchObject({ SMTP_SECURE: true, SMTP_USER: 'user' });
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
    ['SMTP_HOST', undefined],
    ['SMTP_HOST', ''],
    ['SMTP_PORT', undefined],
    ['SMTP_PORT', '0'],
    ['SMTP_SECURE', undefined],
    ['SMTP_SECURE', 'yes'],
    ['MAIL_FROM', undefined],
    ['MAIL_FROM', 'sin arroba'],
    ['MAIL_FROM', 'a@x.cl\r\nBcc: b@x.cl'],
  ])('rejects %s = %s', (name, value) => {
    expect(() => validateEnv({ ...valid, [name]: value })).toThrow(name);
  });

  it.each(['SMTP_USER', 'SMTP_PASS'])(
    'requires the other credential when only %s is set',
    (name) => {
      expect(() => validateEnv({ ...valid, [name]: 'hunter2' })).toThrow(
        'SMTP_PASS',
      );
    },
  );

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
