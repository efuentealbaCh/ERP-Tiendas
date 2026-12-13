import { describe, expect, it } from 'bun:test';
import { formatRut, normalizeRut } from './rut.js';

// RUT ficticios; los dígitos verificadores se calcularon aparte.
describe('normalizeRut', () => {
  it.each([
    ['12345678-5', '12345678-5'],
    ['12.345.678-5', '12345678-5'],
    ['123456785', '12345678-5'],
    ['12.345.6785', '12345678-5'],
    ['  12.345.678-5  ', '12345678-5'],
    ['12.345.678 - 5', '12345678-5'],
    ['\u00a012345678-5\n', '12345678-5'],
    ['\u200e12.345.678\u200b-5\ufeff', '12345678-5'],
    ['10000013-K', '10000013-K'],
    ['10.000.013-k', '10000013-K'],
    ['10000013k', '10000013-K'],
    ['10000004-0', '10000004-0'],
    ['1.234.567-4', '1234567-4'],
    ['01.234.567-4', '1234567-4'],
    ['0012345678-5', '12345678-5'],
    ['11.111.111-1', '11111111-1'],
    ['76.000.000-0', '76000000-0'],
    ['99999999-9', '99999999-9'],
    ['1-9', '1-9'],
  ])('normaliza %j como %s', (input, expected) => {
    expect(normalizeRut(input)).toBe(expected);
  });

  it.each([
    ['vacío', ''],
    ['solo espacios', '   '],
    ['solo separadores', '.-'],
    ['un solo carácter', '5'],
    ['solo K', 'K'],
    ['sin cuerpo', '-5'],
    ['sin dígito verificador', '12345678-'],
    ['dígito verificador errado', '12345678-9'],
    ['K donde no corresponde', '12345678-K'],
    ['número donde corresponde K', '10000013-1'],
    ['cuerpo en cero', '0-0'],
    ['solo ceros con puntos', '00.000.000-0'],
    ['cuerpo de nueve dígitos', '100000000-7'],
    ['letras en el cuerpo', '12A45678-5'],
    ['K en el cuerpo', '1234K678-5'],
    ['puntos mal puestos', '1.2345.678-5'],
    ['puntos seguidos', '12..345.678-5'],
    ['punto antes del guion', '12.345.678.-5'],
    ['espacios dentro del cuerpo', '12 345 678-5'],
    ['dos guiones', '12345678--5'],
    ['guion dentro del cuerpo', '12-345678-5'],
    ['comas', '12,345,678-5'],
    ['signo', '+12345678-5'],
    ['raya tipográfica', '12345678\u20135'],
    ['dígitos de ancho completo', '\uff112345678-5'],
    ['texto alrededor', 'RUT 12345678-5'],
  ])('rechaza %s', (_case, input) => {
    expect(normalizeRut(input)).toBeNull();
  });
});

describe('formatRut', () => {
  it.each([
    ['12345678-5', '12.345.678-5'],
    ['1234567-4', '1.234.567-4'],
    ['10000013-K', '10.000.013-K'],
    ['1-9', '1-9'],
    ['12.345.678-5', '12.345.678-5'],
    ['10000013k', '10.000.013-K'],
  ])('muestra %s como %s', (input, expected) => {
    expect(formatRut(input)).toBe(expected);
  });

  it.each(['', '12345678-9', 'abc'])('rechaza %j', (input) => {
    expect(() => formatRut(input)).toThrow(RangeError);
  });

  it('no incluye el RUT en el mensaje de error', () => {
    expect(() => formatRut('12345678-9')).toThrow(/^El RUT no es válido$/);
  });
});

describe('normalizeRut con entradas que no son texto', () => {
  it.each([5, null, undefined, true, [], {}].map((value) => [value]))(
    'rechaza %p sin lanzar errores',
    (value) => {
      expect(normalizeRut(value)).toBeNull();
    },
  );
});
