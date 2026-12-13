import { describe, expect, it, beforeEach, afterEach } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { apiEnvSchema, migrationsEnvSchema } from './env.validation';
import { loadEnvFile, ROOT_ENV_FILE } from './load-env-file';

const EXAMPLE = path.resolve(import.meta.dirname, '../../../../.env.example');

describe('loadEnvFile', () => {
  let directory: string;
  beforeEach(() => {
    directory = mkdtempSync(path.join(tmpdir(), 'erp-env-'));
  });
  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  function load(
    content: string,
    keys: string[],
    target: Record<string, string> = {},
  ) {
    const file = path.join(directory, '.env');
    writeFileSync(file, content);
    loadEnvFile(file, keys, target);
    return target;
  }

  it('copies only the requested variables', () => {
    expect(load('A=1\nB=2\nC="three words"\n', ['A', 'C', 'D'])).toEqual({
      A: '1',
      C: 'three words',
    });
  });

  it('does not overwrite what the environment already has', () => {
    expect(load('A=file\n', ['A'], { A: 'environment' })).toEqual({
      A: 'environment',
    });
  });

  it('does nothing without a file', () => {
    const target = {};
    loadEnvFile(path.join(directory, 'missing'), ['A'], target);
    expect(target).toEqual({});
  });

  it('looks for the .env of the repository root', () => {
    expect(ROOT_ENV_FILE).toBe(path.join(path.dirname(EXAMPLE), '.env'));
  });

  it('gives the api none of the owner or superuser credentials', () => {
    const target: Record<string, string> = {};
    loadEnvFile(EXAMPLE, Object.keys(apiEnvSchema.shape), target);

    expect(target.DATABASE_URL).toContain('erp_app');
    expect(Object.keys(target)).not.toEqual(
      expect.arrayContaining(['DATABASE_URL_MIGRATIONS']),
    );
    expect(target).not.toHaveProperty('ERP_OWNER_PASSWORD');
    expect(target).not.toHaveProperty('POSTGRES_PASSWORD');
    expect(JSON.stringify(target)).not.toContain('erp_owner');
  });

  it('gives the migration step the owner URL and nothing of the api', () => {
    const target: Record<string, string> = {};
    loadEnvFile(EXAMPLE, Object.keys(migrationsEnvSchema.shape), target);

    expect(Object.keys(target)).toEqual(['DATABASE_URL_MIGRATIONS']);
  });
});
