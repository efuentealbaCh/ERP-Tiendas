import { describe, expect, it, beforeEach, afterEach } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  MIGRATIONS_DIRECTORY,
  planMigrations,
  readMigrations,
  type Migration,
} from './migrator';

describe('readMigrations', () => {
  let directory: string;
  beforeEach(() => {
    directory = mkdtempSync(path.join(tmpdir(), 'erp-migrations-'));
  });
  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  const write = (name: string, sql: string) =>
    writeFileSync(path.join(directory, name), sql);

  it('reads the .sql files in order and ignores the rest', async () => {
    write('0010_third.sql', 'SELECT 3;');
    write('0002_second_one.sql', 'SELECT 2;');
    write('0001_first.sql', 'SELECT 1;');
    write('README.md', 'notes');

    const migrations = await readMigrations(directory);

    expect(migrations.map((migration) => migration.name)).toEqual([
      '0001_first.sql',
      '0002_second_one.sql',
      '0010_third.sql',
    ]);
  });

  it('gives the same checksum with Windows and Unix line endings', async () => {
    write('0001_unix.sql', 'SELECT 1;\nSELECT 2;\n');
    write('0002_windows.sql', 'SELECT 1;\r\nSELECT 2;\r\n');

    const [unix, windows] = await readMigrations(directory);

    expect(unix!.checksum).toMatch(/^[0-9a-f]{64}$/);
    expect(windows!.checksum).toBe(unix!.checksum);
  });

  it.each([
    '1_short.sql',
    '0001-dashes.sql',
    '0001_Upper.sql',
    '0001.sql',
    '0001_upper_extension.SQL',
  ])('rejects the name %s', async (name) => {
    write(name, 'SELECT 1;');

    await expect(readMigrations(directory)).rejects.toThrow(
      'Invalid migration name',
    );
  });

  it('rejects a repeated number', async () => {
    write('0001_one.sql', 'SELECT 1;');
    write('0001_other.sql', 'SELECT 1;');

    await expect(readMigrations(directory)).rejects.toThrow(
      'number 0001 is repeated',
    );
  });

  it('accepts the migrations of the repository', async () => {
    await expect(readMigrations(MIGRATIONS_DIRECTORY)).resolves.toBeDefined();
  });
});

describe('planMigrations', () => {
  const migration = (name: string, checksum = name): Migration => ({
    name,
    checksum,
    sql: '',
  });
  const one = migration('0001_one.sql');
  const two = migration('0002_two.sql');
  const three = migration('0003_three.sql');

  const names = (list: readonly Migration[]) => list.map((item) => item.name);

  it('applies everything to an empty database, in order', () => {
    expect(names(planMigrations([two, one], []).pending)).toEqual([
      one.name,
      two.name,
    ]);
  });

  it('applies only what is missing', () => {
    const plan = planMigrations([one, two, three], [one]);
    expect(names(plan.pending)).toEqual([two.name, three.name]);
    expect(plan.unknown).toEqual([]);
  });

  it('has nothing to do when everything is applied', () => {
    expect(planMigrations([one, two], [two, one]).pending).toEqual([]);
  });

  it('rejects a modified migration', () => {
    expect(() =>
      planMigrations([migration(one.name, 'changed')], [one]),
    ).toThrow('was modified');
  });

  it('rejects a removed migration', () => {
    expect(() => planMigrations([one, three], [one, two])).toThrow(
      'is missing',
    );
  });

  it('rejects a new migration older than the last applied one', () => {
    expect(() => planMigrations([one, two, three], [one, three])).toThrow(
      'is older than the applied',
    );
  });

  it('accepts a database ahead of the files, as after a rollback', () => {
    const plan = planMigrations([one], [one, two, three]);
    expect(plan.pending).toEqual([]);
    expect(plan.unknown).toEqual([two.name, three.name]);
  });

  it('rejects a branch that diverged from the database', () => {
    const other = migration('0002_other.sql');
    expect(() => planMigrations([one, other], [one, three])).toThrow(
      'is older than the applied',
    );
  });
});
