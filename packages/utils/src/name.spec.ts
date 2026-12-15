import { describe, expect, it } from 'bun:test';
import { isNameTaken, nameKey, NAME_KEY_UNICODE_VERSION } from './name.js';

describe('nameKey', () => {
  it.each([
    ['mayúsculas', 'BEBIDAS', 'bebidas'],
    [
      'tildes',
      'Café Ácido Índigo Óptimo Único',
      'cafe acido indigo optimo unico',
    ],
    ['tildes en mayúscula', 'CAFÉ', 'café'],
    ['diéresis', 'Pingüino', 'pinguino'],
    ['otras marcas latinas', 'Crème Brûlée à São', 'creme brulee a sao'],
    ['espacios sobrantes', '  Pan   de\tmolde \n', 'pan de molde'],
    ['invisibles', 'Pan\u200b de\u00ad molde', 'pan de molde'],
    ['texto descompuesto', 'Cafe\u0301', 'Café'],
    ['ñ descompuesta', 'Nin\u0303o', 'NIÑO'],
  ])('iguala %s', (_case, a, b) => {
    expect(nameKey(a)).toBe(nameKey(b));
  });

  it.each([
    ['Peña', 'Pena'],
    ['AÑO', 'ano'],
    ['Pan de molde', 'Pandemolde'],
    ['Pan', 'Panes'],
    ['Coca-Cola', 'Coca Cola'],
  ])('distingue %s de %s', (a, b) => {
    expect(nameKey(a)).not.toBe(nameKey(b));
  });

  it('conserva la ñ y quita las demás marcas', () => {
    expect(nameKey('ÑANDÚ')).toBe('ñandu');
    expect(nameKey('n\u0303\u0301')).toBe('ñ');
    expect(nameKey('n\u0323\u0303')).toBe('ñ');
  });

  it('no quita las marcas de otros alfabetos, que cambian la palabra', () => {
    expect(nameKey('が')).not.toBe(nameKey('か'));
  });

  it('devuelve vacío si no hay nada visible', () => {
    expect(nameKey(' \u200b ')).toBe('');
  });
});

describe('isNameTaken', () => {
  const items = [
    { id: '1', name: 'Bebidas' },
    { id: '2', name: 'Lácteos' },
  ];

  it('detecta un nombre usado al crear', () => {
    expect(isNameTaken('  LACTEOS ', items)).toBe(true);
  });

  it('acepta un nombre libre', () => {
    expect(isNameTaken('Panadería', items)).toBe(false);
  });

  it('acepta cualquier nombre si no hay elementos', () => {
    expect(isNameTaken('Bebidas', [])).toBe(false);
  });

  it('permite conservar el propio nombre al editar', () => {
    expect(isNameTaken('BEBIDAS', items, '1')).toBe(false);
  });

  it('rechaza el nombre de otro elemento al editar', () => {
    expect(isNameTaken('lacteos', items, '1')).toBe(true);
  });

  it('permite conservar el propio nombre aunque ya estuviera repetido', () => {
    const repeated = [...items, { id: '3', name: 'bebidas' }];
    expect(isNameTaken('Bebidas', repeated, '3')).toBe(false);
  });

  it('revisa el nombre si el elemento editado no está en la lista', () => {
    // Por ejemplo, un producto que cambia a una categoría que ya usa su nombre.
    expect(isNameTaken('Bebidas', items, '9')).toBe(true);
  });
});

describe('NAME_KEY_UNICODE_VERSION', () => {
  it('coincide con el Unicode del runtime (al cambiar, regenerar las claves)', () => {
    expect(process.versions.unicode).toBe(NAME_KEY_UNICODE_VERSION);
  });
});
