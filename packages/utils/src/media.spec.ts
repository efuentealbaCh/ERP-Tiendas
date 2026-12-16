import { describe, expect, it } from 'bun:test';
import { mediaOrigin } from './media.js';

describe('mediaOrigin', () => {
  it.each([
    ['https://tienda.cl', 'https://media.tienda.cl'],
    ['https://localhost:8443/', 'https://media.localhost:8443'],
    ['https://Tienda.CL/ingresar?next=/caja', 'https://media.tienda.cl'],
    ['http://erp.test#x', 'http://media.erp.test'],
    ['https://usuario:clave@tienda.cl', 'https://media.tienda.cl'],
  ])('%s → %s', (appUrl, origin) => {
    expect(mediaOrigin(appUrl)).toBe(origin);
  });

  it.each([undefined, '', 'no es una url', 'ftp://tienda.cl', 'https://'])(
    'no hay origen con %p',
    (appUrl) => {
      expect(mediaOrigin(appUrl)).toBeNull();
    },
  );
});
