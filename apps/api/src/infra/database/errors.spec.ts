import { describe, expect, it } from 'bun:test';
import { DatabaseError, isUniqueViolation, pgErrorCode } from './errors';

describe('PostgreSQL errors', () => {
  it('finds a constraint violation through wrapped causes', () => {
    const error = new DatabaseError({
      cause: new Error('query failed', {
        cause: { code: '23505', constraint: 'users_email_key' },
      }),
    });
    expect(pgErrorCode(error)).toBe('23505');
    expect(isUniqueViolation(error, 'users_email_key')).toBe(true);
    expect(isUniqueViolation(error, 'other')).toBe(false);
  });
});
