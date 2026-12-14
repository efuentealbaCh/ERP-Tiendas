import { describe, expect, it } from 'bun:test';
import { normalizeEmail } from '../../http/email';
import { COMMON_PASSWORDS } from './common-passwords';
import { checkNewPassword, PasswordHasher } from './password';

const identity = {
  email: 'maria.perez.gonzalez@ejemplo.cl',
  name: 'María Pérez González',
};
const check = (password: string) => checkNewPassword(password, identity);

describe('checkNewPassword', () => {
  it('accepts a long phrase without composition rules', () => {
    expect(check('el gato duerme en la caja')).toBeNull();
    expect(check('zqxjkvbwmfhplrt')).toBeNull();
  });

  it.each([
    [14, 'too_short'],
    [15, null],
    [128, null],
    [129, 'too_long'],
  ])('judges a password of %i characters as %s', (length, reason) => {
    const password = 'qk vxm zrt wpa 0987 lse bnd hgo yfu cij '
      .repeat(5)
      .slice(0, length);
    expect(check(password) as string | null).toBe(reason);
  });

  it('counts code points after NFKC, not UTF-16 units', () => {
    // 14 emojis son 28 unidades UTF-16.
    expect(check('🐱🐶🐭🐹🐰🦊🐻🐼🐨🐯🦁🐮🐷🐸')).toBe('too_short');
    // La ligadura «ﬃ» se expande a 3 letras: 13 caracteres pasan a ser 15.
    expect(check('ﬃ qzkvwmxpjrtb')).toBeNull();
  });

  it.each([
    'a'.repeat(20),
    '123123123123123123',
    'abcdabcdabcdabcd',
    '123456789012345',
    'abcdefghijklmnopq',
    'zyxwvutsrqponmlk',
  ])('rejects the predictable password %s as common', (password) => {
    expect(check(password)).toBe('common');
  });

  it('rejects the listed passwords, ignoring the case', () => {
    expect(COMMON_PASSWORDS.length).toBeGreaterThan(0);
    for (const password of COMMON_PASSWORDS) {
      expect([...password].length).toBeGreaterThanOrEqual(15);
      expect(check(password.toUpperCase())).toBe('common');
    }
  });

  it.each([
    'maria.perez.gonzalez@ejemplo.cl',
    'MARIA.PEREZ.GONZALEZ@EJEMPLO.CL',
    'maría  pérez gonzález',
  ])('rejects the email or the name as password: %s', (password) => {
    expect(check(password)).toBe('contains_identity');
  });

  it('accepts a password that only includes the name', () => {
    expect(check('María Pérez González 4821 pan')).toBeNull();
  });
});

describe('normalizeEmail', () => {
  it('trims and lowercases', () => {
    expect(normalizeEmail('  Dueña@Ejemplo.CL ')).toBe('dueña@ejemplo.cl');
  });
});

describe('PasswordHasher', () => {
  const hasher = new PasswordHasher();

  it('uses argon2id with the OWASP parameters', async () => {
    await expect(hasher.hash('una clave bastante larga')).resolves.toMatch(
      /^\$argon2id\$v=19\$m=19456,t=2,p=1\$/,
    );
  });

  it('verifies only the right password', async () => {
    const hash = await hasher.hash('una clave bastante larga');

    await expect(hasher.verify(hash, 'una clave bastante larga')).resolves.toBe(
      true,
    );
    await expect(
      hasher.verify(hash, 'una clave bastante larga '),
    ).resolves.toBe(false);
  });

  it('treats the same text in another Unicode form as equal', async () => {
    const phrase = 'canción de cuna larga';
    const hash = await hasher.hash(phrase.normalize('NFC'));

    await expect(hasher.verify(hash, phrase.normalize('NFD'))).resolves.toBe(
      true,
    );
  });

  it('never accepts a password when there is no account', async () => {
    await expect(hasher.verify(null, 'una clave bastante larga')).resolves.toBe(
      false,
    );
  });
});
