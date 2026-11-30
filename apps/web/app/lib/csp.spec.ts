import { describe, expect, it } from 'vitest';
import { buildCsp, createNonce, mediaOrigin } from './csp';

describe('CSP', () => {
  const policy = buildCsp('abc123', 'https://media.tienda.cl');
  const directive = (name: string) =>
    policy
      .split('; ')
      .find((part) => part.startsWith(`${name} `))
      ?.slice(name.length + 1);

  it('solo permite scripts propios o con el nonce de la solicitud', () => {
    expect(directive('script-src')).toBe("'self' 'nonce-abc123'");
    expect(policy).not.toContain('unsafe-');
  });

  it('cierra el resto según el diseño', () => {
    expect(directive('default-src')).toBe("'self'");
    expect(directive('connect-src')).toBe("'self'");
    expect(directive('img-src')).toBe("'self' data: https://media.tienda.cl");
    expect(directive('frame-ancestors')).toBe("'none'");
    expect(directive('base-uri')).toBe("'self'");
    expect(directive('form-action')).toBe("'self'");
    expect(directive('object-src')).toBe("'none'");
  });

  it('el origen de las imágenes sale de la URL pública', () => {
    expect(mediaOrigin('https://tienda.cl')).toBe('https://media.tienda.cl');
    expect(mediaOrigin('https://localhost:8443/')).toBe(
      'https://media.localhost:8443',
    );
    expect(mediaOrigin(undefined)).toBeNull();
    expect(mediaOrigin('no es una url')).toBeNull();
    expect(buildCsp('n', null)).toContain("img-src 'self' data:;");
  });

  it('cada nonce es distinto y tiene 128 bits', () => {
    const first = createNonce();
    expect(first).toMatch(/^[0-9a-f]{32}$/);
    expect(createNonce()).not.toBe(first);
  });
});
