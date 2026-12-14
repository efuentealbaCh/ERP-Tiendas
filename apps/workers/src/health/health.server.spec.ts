import { describe, expect, it, beforeAll, afterAll } from 'bun:test';
import {
  checkHealth,
  closeServer,
  createHealthServer,
  listen,
  type HealthProbes,
} from './health.server';

const healthy: HealthProbes = {
  pingValkey: async () => 'PONG',
  workersRunning: () => true,
};

describe('checkHealth', () => {
  it('is ok with Valkey up and the workers running', async () => {
    await expect(checkHealth(healthy)).resolves.toEqual({
      status: 'ok',
      checks: { valkey: 'up', workers: 'running' },
    });
  });

  it.each<[string, HealthProbes['pingValkey']]>([
    ['the ping fails', () => Promise.reject(new Error('x'))],
    [
      'the ping throws',
      () => {
        throw new Error('x');
      },
    ],
    ['the ping never answers', () => new Promise(() => {})],
    ['the reply is unexpected', async () => 'LOADING'],
  ])('reports Valkey down when %s', async (_case, pingValkey) => {
    const report = await checkHealth({ ...healthy, pingValkey }, 30);
    expect(report.status).toBe('error');
    expect(report.checks.valkey).toBe('down');
  });

  it('is an error when the workers are stopped', async () => {
    const probes = { ...healthy, workersRunning: () => false };
    await expect(checkHealth(probes)).resolves.toEqual({
      status: 'error',
      checks: { valkey: 'up', workers: 'stopped' },
    });
  });
});

describe('health server', () => {
  let running = true;
  const server = createHealthServer({
    ...healthy,
    workersRunning: () => running,
  });
  let base: string;

  beforeAll(async () => {
    base = `http://127.0.0.1:${await listen(server, 0)}`;
  });
  afterAll(() => closeServer(server));

  it('answers 200 and then 503 on GET /health', async () => {
    expect((await fetch(`${base}/health`)).status).toBe(200);
    running = false;
    expect((await fetch(`${base}/health`)).status).toBe(503);
  });

  it('answers 404 to anything else', async () => {
    expect((await fetch(`${base}/other`)).status).toBe(404);
    const post = await fetch(`${base}/health`, { method: 'POST' });
    expect(post.status).toBe(404);
  });

  it('rejects when the port is taken', async () => {
    const other = createHealthServer(healthy);
    await expect(listen(other, Number(new URL(base).port))).rejects.toThrow(
      /EADDRINUSE|port .* in use/,
    );
  });
});
