import { describe, expect, it, mock } from 'bun:test';
import { EventEmitter } from 'node:events';
import { captureLogger } from '../test/support/capture-logger';
import { DEFAULT_TIMEOUTS } from './app';
import { installShutdownHandlers, SHUTDOWN_DEADLINE_MS } from './shutdown';

function setup(close: () => Promise<void>, deadlineMs = 1_000) {
  const signals = new EventEmitter();
  const log = captureLogger();
  const closeSpy = mock(close);
  let exited: (code: number) => void;
  const exitCode = new Promise<number>((resolve) => (exited = resolve));
  const exit = mock((code: number) => exited(code));
  installShutdownHandlers({
    close: closeSpy,
    logger: log.logger,
    deadlineMs,
    signals,
    exit,
  });
  return { signals, log, close: closeSpy, exit, exitCode };
}

describe('installShutdownHandlers', () => {
  it.each(['SIGTERM', 'SIGINT'])('closes and exits 0 on %s', async (signal) => {
    const test = setup(() => Promise.resolve());
    test.signals.emit(signal);

    await expect(test.exitCode).resolves.toBe(0);
    expect(test.close).toHaveBeenCalledTimes(1);
  });

  it('closes only once when the signal repeats', async () => {
    const test = setup(() => Promise.resolve());
    test.signals.emit('SIGTERM');
    test.signals.emit('SIGTERM');
    test.signals.emit('SIGINT');

    await test.exitCode;
    expect(test.close).toHaveBeenCalledTimes(1);
    expect(test.exit).toHaveBeenCalledTimes(1);
  });

  it('exits 1 if closing fails', async () => {
    const test = setup(() => Promise.reject(new Error('boom')));
    test.signals.emit('SIGTERM');

    await expect(test.exitCode).resolves.toBe(1);
    expect(test.log.output()).toContain('boom');
  });

  it('forces exit 1 if closing never ends', async () => {
    const test = setup(() => new Promise(() => undefined), 50);
    test.signals.emit('SIGTERM');

    await expect(test.exitCode).resolves.toBe(1);
    expect(test.log.output()).toContain('Shutdown deadline exceeded');
  });

  it('gives every resource its time before the forced exit and Docker', () => {
    const { httpDrainMs, valkeyCloseMs, postgresCloseMs } = DEFAULT_TIMEOUTS;

    expect(httpDrainMs + valkeyCloseMs + postgresCloseMs).toBeLessThan(
      SHUTDOWN_DEADLINE_MS,
    );
    expect(SHUTDOWN_DEADLINE_MS).toBeLessThan(10_000);
  });
});
