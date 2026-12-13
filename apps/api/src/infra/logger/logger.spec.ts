import { describe, expect, it } from 'bun:test';
import { captureLogger } from '../../../test/support/capture-logger';
import { serializeError } from './logger';

describe('createLogger', () => {
  it('writes one JSON object per line with level, time and service', () => {
    const log = captureLogger();
    log.logger.info({ port: 3000 }, 'listening');

    expect(log.entries()).toEqual([
      {
        level: 'info',
        time: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
        service: 'test',
        port: 3000,
        msg: 'listening',
      },
    ]);
  });

  it('drops the error properties where secrets and row data travel', () => {
    const log = captureLogger();
    const err = Object.assign(new Error('WRONGPASS invalid password'), {
      code: 'ERR_X',
      // ioredis: el comando AUTH lleva la clave.
      command: { name: 'auth', args: ['valkey-secret'] },
      // ERR_INVALID_URL: la URL completa.
      input: 'redis://:url-secret@host',
      // PostgreSQL: valores de filas.
      detail: 'Key (email)=(person@example.com) already exists.',
    });
    log.logger.error({ err }, 'failed');

    const [entry] = log.entries();
    expect(Object.keys(entry!.err as object).sort()).toEqual([
      'code',
      'message',
      'stack',
      'type',
    ]);
    expect(log.output()).not.toMatch(/valkey-secret|url-secret|person@/);
  });

  it('hides the credentials of any URL in the message or the stack', () => {
    const serialized = serializeError(
      new Error(
        'cannot reach postgresql://erp_app:p4ss@db:5432/erp nor redis://:k3y@valkey:6379',
      ),
    );

    expect(serialized.message).toBe(
      'cannot reach postgresql://***@db:5432/erp nor redis://***@valkey:6379',
    );
    expect(serialized.stack).not.toMatch(/p4ss|k3y/);
  });

  it('hides a password that contains an at sign', () => {
    expect(serializeError(new Error('redis://:a@b@host:1')).message).toBe(
      'redis://***@host:1',
    );
  });

  it('explains an AggregateError with its inner messages', () => {
    const error = new AggregateError(
      [
        new Error('connect ECONNREFUSED ::1:5432'),
        new Error('cannot reach redis://:k3y@127.0.0.1'),
      ],
      '',
    );

    expect(serializeError(error).message).toBe(
      'connect ECONNREFUSED ::1:5432; cannot reach redis://***@127.0.0.1',
    );
  });

  it('accepts values that are not errors', () => {
    expect(serializeError('redis://:k3y@host')).toEqual({
      type: 'string',
      message: 'redis://***@host',
    });
    expect(serializeError(undefined).message).toBe('undefined');
  });
});
