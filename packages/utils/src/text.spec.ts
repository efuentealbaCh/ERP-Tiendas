import { describe, expect, it } from 'bun:test';
import { cleanLine, cleanText, hasVisibleText } from './text.js';

describe('cleanLine', () => {
  it.each([
    ['vacío', '', ''],
    ['solo espacios y saltos', ' \t\r\n ', ''],
    ['espacios sobrantes', '  Café   del    Sur  ', 'Café del Sur'],
    ['saltos de línea y tabulaciones', 'Café\r\ndel\tSur', 'Café del Sur'],
    ['separadores Unicode', 'a\u2028b\u2029c\u0085d\ve\ff', 'a b c d e f'],
    ['espacio de no separación', 'a\u00a0\u3000b', 'a b'],
  ])('limpia %s', (_case, input, expected) => {
    expect(cleanLine(input)).toBe(expected);
  });

  it.each([
    ['ancho cero', '\u200b'],
    ['no unión de ancho cero', '\u200c'],
    ['unión de ancho cero', '\u200d'],
    ['unidor de palabras', '\u2060'],
    ['marca de orden de bytes', '\ufeff'],
    ['guion opcional', '\u00ad'],
    ['control bidireccional', '\u202e'],
    ['unidor de grafemas', '\u034f'],
    ['relleno hangul', '\u3164'],
    ['selector de variación', '\ufe0f'],
    ['carácter de etiqueta', '\u{e0041}'],
    ['nulo', '\u0000'],
    ['escape', '\u001b'],
    ['control C1', '\u009f'],
    ['sustituto suelto', '\ud800'],
  ])('quita el carácter invisible: %s', (_case, invisible) => {
    expect(cleanLine(`${invisible}Pa${invisible}n${invisible}`)).toBe('Pan');
    expect(cleanLine(invisible)).toBe('');
  });

  it('no deja dos espacios al quitar un invisible entre ellos', () => {
    expect(cleanLine('a \u200b b')).toBe('a b');
  });

  it('compone el texto Unicode descompuesto', () => {
    expect(cleanLine('Cafe\u0301 N\u0303u\u0303n\u0303oa')).toBe('Café Ñũñoa');
  });

  it('compone también si un invisible separaba la letra de su tilde', () => {
    expect(cleanLine('e\u200b\u0301')).toBe('é');
  });

  it('conserva signos, tildes, ñ y emojis', () => {
    expect(cleanLine('¿Piñón & Cía. 🍞?')).toBe('¿Piñón & Cía. 🍞?');
  });
});

describe('cleanText', () => {
  it.each([
    ['vacío', '', ''],
    ['solo líneas en blanco', ' \n\t\n \r\n', ''],
    ['saltos de línea simples', 'uno\ndos', 'uno\ndos'],
    ['una línea en blanco', 'uno\n\ndos', 'uno\n\ndos'],
    ['varias líneas en blanco', 'uno\n\n\n\n\ndos', 'uno\n\ndos'],
    ['líneas en blanco con espacios', 'uno\n \t\n\u00a0\n\ndos', 'uno\n\ndos'],
    [
      'líneas en blanco con invisibles',
      'uno\n\u200b\n\ufeff\ndos',
      'uno\n\ndos',
    ],
    ['saltos de Windows y antiguos', 'uno\r\ndos\rtres', 'uno\ndos\ntres'],
    ['separadores Unicode', 'a\u2028b\u2029c\u0085d\ve\ff', 'a\nb\nc\nd\ne\nf'],
    ['bordes', '\n\n  uno  \n\n', 'uno'],
    ['espacios al final de línea', 'uno   \ndos\t', 'uno\ndos'],
  ])('limpia %s', (_case, input, expected) => {
    expect(cleanText(input)).toBe(expected);
  });

  it('conserva los espacios y la sangría dentro del texto', () => {
    expect(cleanText('lista:\n  - a  b\n\t- c')).toBe(
      'lista:\n  - a  b\n\t- c',
    );
  });

  it('quita invisibles y compone el texto descompuesto', () => {
    expect(cleanText('Devolucio\u0301n\u0000 par\u200bcial\u202e')).toBe(
      'Devolución parcial',
    );
  });
});

describe('idempotencia', () => {
  const input = '  \u200bNota:\r\n\r\n\r\n   e\u200b\u0301l  \ud800 \n';

  it.each([cleanLine, cleanText])(
    '%p aplicada dos veces no cambia',
    (clean) => {
      expect(clean(clean(input))).toBe(clean(input));
    },
  );
});

describe('entradas que no son texto', () => {
  it.each([5, null, undefined, true, [], {}].map((value) => [value]))(
    'devuelve %p sin cambios para que la validación lo rechace',
    (value) => {
      expect(cleanLine(value)).toBe(value);
      expect(cleanText(value)).toBe(value);
    },
  );
});

describe('hasVisibleText', () => {
  it.each(['Ñ', '7', '#', 'a b', '😀'])('%p tiene algo visible', (value) => {
    expect(hasVisibleText(value)).toBe(true);
  });

  it.each([
    ['vacío', ''],
    ['espacios', '   '],
    ['braille en blanco', '\u2800'],
    ['uso privado', '\uE000'],
    ['tilde combinable suelta', '\u0303'],
    ['ancho cero', '\u200B'],
  ])('%s no tiene nada visible', (_case, value) => {
    expect(hasVisibleText(value)).toBe(false);
  });
});
