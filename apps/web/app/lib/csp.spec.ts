import { describe, expect, it } from 'vitest';
import { buildCsp, createNonce } from './csp';

describe('CSP', () => {
  const policy = buildCsp('abc123', 'https://media.tienda.cl');
  const directive = (name: string) =>
    policy
      .split('; ')
      .find((part) => part.startsWith(`${name} `))
      ?.slice(name.length + 1);

  it('solo permite scripts propios o con el nonce de la solicitud', () => {
    expect(directive('script-src')?.split(' ')).toEqual([
      "'self'",
      "'nonce-abc123'",
      "'wasm-unsafe-eval'",
    ]);
  });

  it('el lector de la cámara compila WebAssembly, pero nada evalúa texto', () => {
    const sources = policy.split(/[;\s]+/);
    expect(sources).toContain("'wasm-unsafe-eval'");
    expect(sources).not.toContain("'unsafe-eval'");
    expect(sources).not.toContain("'unsafe-inline'");
    // El lector no usa workers: no hay que abrirles nada.
    expect(directive('worker-src')).toBeUndefined();
  });

  it('admite la vista previa de una foto aún sin subir, solo como imagen', () => {
    expect(directive('img-src')?.split(' ')).toContain('blob:');
    expect(directive('script-src')).not.toContain('blob:');
  });

  it('cierra el resto según el diseño', () => {
    expect(directive('default-src')).toBe("'self'");
    expect(directive('connect-src')).toBe("'self'");
    expect(directive('img-src')).toBe(
      "'self' data: blob: https://media.tienda.cl",
    );
    expect(directive('frame-ancestors')).toBe("'none'");
    expect(directive('base-uri')).toBe("'self'");
    expect(directive('form-action')).toBe("'self'");
    expect(directive('object-src')).toBe("'none'");
  });

  it('sin origen de imágenes solo admite las propias', () => {
    expect(buildCsp('n', null)).toContain("img-src 'self' data: blob:;");
  });

  it('cada nonce es distinto y tiene 128 bits', () => {
    const first = createNonce();
    expect(first).toMatch(/^[0-9a-f]{32}$/);
    expect(createNonce()).not.toBe(first);
  });
});
