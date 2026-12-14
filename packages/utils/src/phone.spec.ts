import { describe, expect, it } from 'bun:test';
import { formatPhone, normalizePhone } from './phone.js';

// Teléfonos ficticios.
describe('normalizePhone', () => {
  it.each([
    ['+56912345678', '+56912345678'],
    ['56912345678', '+56912345678'],
    ['912345678', '+56912345678'],
    ['  +56 9 1234 5678  ', '+56912345678'],
    ['9-1234-5678', '+56912345678'],
    ['9.1234.5678', '+56912345678'],
    ['(+56) 9 1234 5678', '+56912345678'],
    ['\u202a+56\u00a09\u00a01234\u00a05678\u202c', '+56912345678'],
    ['22 345 6789', '+56223456789'],
    ['(2) 2345 6789', '+56223456789'],
    ['+56 32 234 5678', '+56322345678'],
    ['(41) 234 5678', '+56412345678'],
    // Nueve dígitos que empiezan en 56 son un número nacional, no el prefijo.
    ['56 2345 678', '+56562345678'],
  ])('normaliza %j como %s', (input, expected) => {
    expect(normalizePhone(input)).toBe(expected);
  });

  it.each([
    ['vacío', ''],
    ['solo espacios', '   '],
    ['solo el prefijo', '+56'],
    ['solo separadores', '() - .'],
    ['ocho dígitos', '23456789'],
    ['móvil sin el 9 inicial', '81234567'],
    ['fijo sin código de área', '2345678'],
    ['diez dígitos', '9123456789'],
    ['prefijo del país y ocho dígitos', '+56 9123 4567'],
    ['prefijo del país y diez dígitos', '+56 9 1234 56789'],
    ['número que empieza en 0', '012345678'],
    ['número que empieza en 1', '123456789'],
    ['cero troncal tras el prefijo', '+56 09 1234 5678'],
    ['prefijo con 00', '0056912345678'],
    ['número argentino', '+54 9 11 1234 5678'],
    ['número estadounidense', '+1 555 010 0000'],
    ['signo + sin el prefijo de Chile', '+912345678'],
    ['signo + al medio', '56+912345678'],
    ['dos signos +', '++56912345678'],
    ['letras', '9 1234 ABCD'],
    ['anexo', '22 345 6789 ext. 12'],
    ['barra', '9/1234/5678'],
    ['dos números', '912345678, 987654321'],
  ])('rechaza %s', (_case, input) => {
    expect(normalizePhone(input)).toBeNull();
  });
});

describe('formatPhone', () => {
  it.each([
    ['+56912345678', '+56 9 1234 5678'],
    ['+56223456789', '+56 2 2345 6789'],
    ['+56322345678', '+56 32 234 5678'],
    ['912345678', '+56 9 1234 5678'],
  ])('muestra %s como %s', (input, expected) => {
    expect(formatPhone(input)).toBe(expected);
  });

  it.each(['', '+1 555 010 0000', 'abc'])('rechaza %j', (input) => {
    expect(() => formatPhone(input)).toThrow(RangeError);
  });

  it('no incluye el teléfono en el mensaje de error', () => {
    expect(() => formatPhone('23456789')).toThrow(/^El teléfono no es válido$/);
  });
});

describe('normalizePhone con entradas que no son texto', () => {
  it.each([5, null, undefined, true, [], {}].map((value) => [value]))(
    'rechaza %p sin lanzar errores',
    (value) => {
      expect(normalizePhone(value)).toBeNull();
    },
  );
});
