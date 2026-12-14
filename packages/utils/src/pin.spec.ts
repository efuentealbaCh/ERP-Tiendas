import { describe, expect, it } from 'bun:test';
import { checkPin } from './pin.js';

describe('checkPin', () => {
  it.each(['1357', '90210', '482916', '0007', '1122', '1235', '9013'])(
    'accepts %s',
    (pin) => {
      expect(checkPin(pin)).toBeNull();
    },
  );

  it.each([
    '',
    '135',
    '1357924',
    '13a7',
    ' 1357',
    '1357\n',
    '13.57',
    '-1357',
    '１３５７',
    '١٣٥٧',
  ])('rejects the format of %j', (pin) => {
    expect(checkPin(pin)).toBe('format');
  });

  it.each([
    '1111',
    '000000',
    '99999',
    '1234',
    '4321',
    '012345',
    '987654',
    '7890',
    '0987',
    '890123',
  ])('rejects %s as trivial', (pin) => {
    expect(checkPin(pin)).toBe('trivial');
  });
});
