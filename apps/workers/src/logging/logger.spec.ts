import { describe, expect, it } from 'bun:test';
import { runInNewContext } from 'node:vm';
import { captureLogger } from '../testing/helpers';
import { serializeError } from './logger';

describe('logger', () => {
  it('writes JSON lines that identify the service', () => {
    const { logger, lines } = captureLogger();
    logger.info('hello');
    expect(JSON.parse(lines[0] as string)).toMatchObject({
      service: 'workers',
      msg: 'hello',
    });
  });

  it('drops the extra properties of errors, which may hold payloads', () => {
    const { logger, lines } = captureLogger();
    const error = Object.assign(new Error('boom'), {
      code: 'ECONNREFUSED',
      command: { name: 'evalsha', args: ['secret-payload'] },
    });
    logger.error({ err: error }, 'failed');
    expect(lines[0]).not.toContain('secret-payload');
    expect(JSON.parse(lines[0] as string).err).toMatchObject({
      type: 'Error',
      message: 'boom',
      code: 'ECONNREFUSED',
    });
  });

  it('serializes errors created in another realm', () => {
    const foreign = runInNewContext('new Error("from elsewhere")') as unknown;
    expect(foreign).not.toBeInstanceOf(Error);
    expect(serializeError(foreign)).toMatchObject({
      message: 'from elsewhere',
    });
  });

  it('does not serialize values that are not errors', () => {
    expect(serializeError({ password: 'x' })).toEqual({
      message: 'Non-error thrown',
    });
  });
});
