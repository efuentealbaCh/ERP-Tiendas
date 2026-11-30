import { describe, expect, it } from 'vitest';
import { safeNext } from './safe-next';

describe('safeNext', () => {
  it.each(['/equipo', '/auditoria?action=store.created', '/cuenta#pin'])(
    'conserva la ruta propia %s',
    (path) => expect(safeNext(path)).toBe(path),
  );

  it.each([
    undefined,
    null,
    42,
    '',
    'equipo',
    'https://malo.example/x',
    '//malo.example',
    '/\\malo.example',
    '\\\\malo.example',
    '/\t/malo.example',
    '/\n/malo.example',
    '/..//malo.example',
    '/a/..//malo.example',
    'javascript:alert(1)',
    ' /equipo',
    '/ingresar',
    '/ingresar?next=%2Fequipo',
    '/x/../ingresar',
    '/api/auth/me',
  ])('reemplaza %j por el inicio', (value) => {
    expect(safeNext(value)).toBe('/inicio');
  });

  it('admite otro destino por defecto', () => {
    expect(safeNext('//x', '/plataforma')).toBe('/plataforma');
  });
});
