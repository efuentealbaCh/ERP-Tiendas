import { describe, expect, it, beforeAll, afterAll } from 'bun:test';
import { createServer, type Server } from 'node:http';
import express from 'express';
import { parseSetCookie } from 'cookie';
import { closeHttpServer, listen } from '../../http/http-server';
import {
  clearSessionCookies,
  readSessionCookies,
  setSessionCookies,
} from './cookies';

let server: Server;
let base: string;

beforeAll(async () => {
  const app = express();
  app.get('/set', (_request, response) => {
    setSessionCookies(response, {
      accessToken: 'access',
      refreshToken: 'refresh',
      refreshExpiresAt: new Date(Date.now() + 60_000),
    });
    response.end();
  });
  app.get('/clear', (_request, response) => {
    clearSessionCookies(response);
    response.end();
  });
  app.get('/read', (request, response) => {
    response.json(readSessionCookies(request));
  });
  server = createServer(app);
  const { port } = await listen(server, 0, '127.0.0.1');
  base = `http://127.0.0.1:${port}`;
});
afterAll(() => closeHttpServer(server, 100));

async function setCookiesOf(path: string) {
  const response = await fetch(`${base}${path}`);
  return response.headers
    .getSetCookie()
    .map((header) => parseSetCookie(header));
}

async function read(cookie: string) {
  const response = await fetch(`${base}/read`, { headers: { cookie } });
  return response.json();
}

describe.each(['/set', '/clear'])('session cookies of %s', (path) => {
  it('gives the access cookie what the __Host- prefix requires', async () => {
    const [access] = await setCookiesOf(path);

    // Sin alguno de estos atributos el navegador descarta la cookie entera.
    expect(access).toMatchObject({
      name: '__Host-erp_at',
      path: '/',
      secure: true,
      httpOnly: true,
      sameSite: 'lax',
    });
    expect(access).not.toHaveProperty('domain');
  });

  it('keeps the refresh cookie limited to the sign-in routes', async () => {
    const cookies = await setCookiesOf(path);

    expect(cookies).toHaveLength(2);
    expect(cookies[1]).toMatchObject({
      name: 'erp_rt',
      path: '/api/auth',
      secure: true,
      httpOnly: true,
      sameSite: 'strict',
    });
  });
});

describe('reading the session cookies', () => {
  it('takes the access token from the prefixed cookie', async () => {
    await expect(read('__Host-erp_at=a; erp_rt=r')).resolves.toEqual({
      accessToken: 'a',
      refreshToken: 'r',
    });
  });

  // Un subdominio puede fijar `erp_at` para todo el dominio, pero no `__Host-`.
  it('ignores the cookie without the prefix', async () => {
    await expect(read('erp_at=planted')).resolves.toEqual({});
    await expect(read('erp_at=planted; __Host-erp_at=a')).resolves.toEqual({
      accessToken: 'a',
    });
  });
});
