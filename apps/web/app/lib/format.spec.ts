import { describe, expect, it } from 'vitest';
import { initialsOf } from './format';

describe('initialsOf', () => {
  it.each([
    ['Carmen Núñez', 'CN'],
    ['Junta de Vecinos 14', 'JV'],
    ['María de los Ángeles', 'MÁ'],
    ['La Esquina', 'LE'],
    ['  ñandú  ', 'Ñ'],
  ])('%s', (name, expected) => {
    expect(initialsOf(name)).toBe(expected);
  });
});
