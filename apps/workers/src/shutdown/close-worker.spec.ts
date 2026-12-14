import { describe, expect, it, mock } from 'bun:test';
import { captureLogger } from '../testing/helpers';
import { closeWorker } from './close-worker';
import { settlesWithin } from './deadline';

const timeouts = { drainMs: 200, offlineMs: 20 };
const never = () => new Promise<void>(() => {});
const after = (ms: number) => () =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

function connections(ready: boolean) {
  return { allReady: () => ready, disconnectAll: mock() };
}

describe('settlesWithin', () => {
  it('is true when the promise settles in time, even if it rejects', async () => {
    await expect(settlesWithin(Promise.resolve(), 50)).resolves.toBe(true);
    await expect(
      settlesWithin(Promise.reject(new Error('x')), 50),
    ).resolves.toBe(true);
  });

  it('is false when the time runs out', async () => {
    await expect(settlesWithin(never(), 10)).resolves.toBe(false);
  });
});

describe('closeWorker', () => {
  const { logger } = captureLogger();

  it('waits for in-flight jobs while Valkey is available', async () => {
    const links = connections(true);
    const worker = { name: 'q', close: after(60) };
    await expect(closeWorker(worker, links, timeouts, logger)).resolves.toBe(
      true,
    );
    expect(links.disconnectAll).not.toHaveBeenCalled();
  });

  it('disconnects when the drain time runs out', async () => {
    const links = connections(true);
    const worker = { name: 'q', close: never };
    await expect(closeWorker(worker, links, timeouts, logger)).resolves.toBe(
      false,
    );
    expect(links.disconnectAll).toHaveBeenCalledTimes(1);
  });

  it('only waits the short time without Valkey', async () => {
    const links = connections(false);
    const worker = { name: 'q', close: after(100) };
    await expect(closeWorker(worker, links, timeouts, logger)).resolves.toBe(
      false,
    );
    expect(links.disconnectAll).toHaveBeenCalledTimes(1);
  });

  it('reports a close that fails', async () => {
    const worker = { name: 'q', close: () => Promise.reject(new Error('x')) };
    await expect(
      closeWorker(worker, connections(true), timeouts, logger),
    ).resolves.toBe(false);
  });
});
