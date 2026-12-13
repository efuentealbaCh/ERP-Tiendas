import { describe, expect, it } from 'bun:test';
import path from 'node:path';
import { envSchema } from './env.validation';
import { loadEnvFile, ROOT_ENV_FILE } from './load-env-file';

const EXAMPLE = path.resolve(import.meta.dirname, '../../../../.env.example');

describe('loadEnvFile', () => {
  it('gives the workers only the variables of their schema', () => {
    const target: Record<string, string> = {};
    loadEnvFile(EXAMPLE, Object.keys(envSchema.shape), target);

    expect(Object.keys(target).sort()).toEqual(
      [
        'HEALTH_PORT',
        'MAIL_FROM',
        'NODE_ENV',
        'SMTP_HOST',
        'SMTP_PASS',
        'SMTP_PORT',
        'SMTP_SECURE',
        'SMTP_USER',
        'VALKEY_URL',
      ].sort(),
    );
    // En desarrollo el correo va a Mailpit.
    expect(target).toMatchObject({ SMTP_HOST: 'localhost', SMTP_PORT: '1025' });
    expect(JSON.stringify(target)).not.toContain('erp_owner');
  });

  it('does not overwrite what the environment already has', () => {
    const target: Record<string, string> = { HEALTH_PORT: '4000' };
    loadEnvFile(EXAMPLE, ['HEALTH_PORT'], target);

    expect(target.HEALTH_PORT).toBe('4000');
  });

  it('does nothing without a file', () => {
    const target = {};
    loadEnvFile(`${EXAMPLE}.missing`, ['NODE_ENV'], target);

    expect(target).toEqual({});
  });

  it('looks for the .env of the repository root', () => {
    expect(ROOT_ENV_FILE).toBe(path.join(path.dirname(EXAMPLE), '.env'));
  });
});
