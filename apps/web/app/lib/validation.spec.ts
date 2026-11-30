import { PASSWORD_MIN_LENGTH } from '@app/types';
import { describe, expect, it } from 'vitest';
import {
  acceptInvitationSchema,
  changePasswordSchema,
  inviteSchema,
  loginSchema,
  newBusinessSchema,
  pinFormSchema,
  resetPasswordSchema,
  storeSchema,
  suspendSchema,
} from './validation';

const GOOD = 'una frase bien larga';
const paths = (result: {
  error?: { issues: { path: PropertyKey[] }[] } | undefined;
}) => result.error?.issues.map((issue) => issue.path.join('.')) ?? [];

describe('claves', () => {
  const accept = acceptInvitationSchema({ accountExists: false });
  const values = (password: string) => ({
    name: 'Ana',
    password,
    confirmation: password,
  });

  it(`exige ${PASSWORD_MIN_LENGTH} caracteres en una clave nueva`, () => {
    const short = 'x'.repeat(PASSWORD_MIN_LENGTH - 1);
    expect(paths(accept.safeParse(values(short)))).toEqual(['password']);
    expect(accept.safeParse(values(`${short}x`)).success).toBe(true);
  });

  it('admite hasta 128 y rechaza 129', () => {
    expect(accept.safeParse(values('x'.repeat(128))).success).toBe(true);
    expect(accept.safeParse(values('x'.repeat(129))).success).toBe(false);
  });

  it('cuenta puntos de código, como la api', () => {
    expect(accept.safeParse(values('🌵'.repeat(14))).success).toBe(false);
    expect(accept.safeParse(values('🌵'.repeat(15))).success).toBe(true);
  });

  it('no recorta ni cambia la clave', () => {
    const spaced = `  ${GOOD}  `;
    expect(accept.parse(values(spaced)).password).toBe(spaced);
  });

  it('exige que la repetición coincida', () => {
    const result = accept.safeParse({ ...values(GOOD), confirmation: 'otra' });
    expect(paths(result)).toEqual(['confirmation']);
  });

  it('con una cuenta existente solo pide su clave, sin largo mínimo', () => {
    const existing = acceptInvitationSchema({ accountExists: true });
    const form = { name: '', confirmation: '' };
    expect(existing.safeParse({ ...form, password: 'corta' }).success).toBe(
      true,
    );
    expect(existing.safeParse({ ...form, password: '' }).success).toBe(false);
  });

  it('pide el nombre al activar solo si hace falta', () => {
    const form = { name: ' ', password: GOOD, confirmation: GOOD };
    expect(
      paths(resetPasswordSchema({ nameRequired: true }).safeParse(form)),
    ).toEqual(['name']);
    expect(
      resetPasswordSchema({ nameRequired: false }).safeParse(form).success,
    ).toBe(true);
  });

  it('al cambiar la clave exige la actual y una nueva válida', () => {
    const result = changePasswordSchema.safeParse({
      currentPassword: '',
      newPassword: 'corta',
      confirmation: 'corta',
    });
    expect(paths(result)).toEqual(['currentPassword', 'newPassword']);
  });
});

describe('ingreso', () => {
  const login = (email: string) =>
    loginSchema.safeParse({ email, password: 'x' });

  it('no aplica el largo mínimo de la clave', () => {
    expect(login('a@b.cl').success).toBe(true);
  });

  it('exige un correo con forma válida', () => {
    expect(paths(login('ana'))).toEqual(['email']);
  });

  it('quita los espacios de los bordes del correo', () => {
    expect(login(' a@b.cl ').data?.email).toBe('a@b.cl');
  });
});

describe('datos del negocio y del local', () => {
  const base = { name: 'Almacén', rut: '', ownerEmail: 'a@b.cl' };

  it('limpia el nombre y rechaza uno vacío o de más de 100', () => {
    expect(
      newBusinessSchema.parse({ ...base, name: '  Mi   local ' }).name,
    ).toBe('Mi local');
    for (const name of [' ​ ', 'x'.repeat(101)]) {
      expect(paths(newBusinessSchema.safeParse({ ...base, name }))).toEqual([
        'name',
      ]);
    }
  });

  it('acepta el RUT vacío o válido y rechaza uno mal escrito', () => {
    const rut = (value: string) =>
      newBusinessSchema.safeParse({ ...base, rut: value });
    expect(rut('').success).toBe(true);
    expect(rut('12.345.678-5').success).toBe(true);
    expect(paths(rut('12.345.678-0'))).toEqual(['rut']);
  });

  it('limita el local a 80 de nombre y 200 de dirección', () => {
    const result = storeSchema.safeParse({
      name: 'x'.repeat(81),
      address: 'x'.repeat(201),
      timezone: 'America/Santiago',
    });
    expect(paths(result)).toEqual(['name', 'address']);
  });

  it('exige un motivo para suspender', () => {
    const reason = (value: string) =>
      suspendSchema.safeParse({ reason: value }).success;
    expect(reason(' \n ')).toBe(false);
    expect(reason('x'.repeat(501))).toBe(false);
    expect(reason('Falta de pago')).toBe(true);
  });
});

describe('invitar', () => {
  const base = {
    email: 'a@b.cl',
    roles: ['cashier'],
    allStores: true,
    storeIds: [],
  };

  it('exige al menos un rol', () => {
    expect(paths(inviteSchema.safeParse({ ...base, roles: [] }))).toEqual([
      'roles',
    ]);
  });

  it('exige elegir locales si no son todos', () => {
    const some = { ...base, allStores: false };
    expect(paths(inviteSchema.safeParse(some))).toEqual(['storeIds']);
    expect(inviteSchema.safeParse({ ...some, storeIds: ['s1'] }).success).toBe(
      true,
    );
  });
});

describe('PIN', () => {
  const form = (pin: string, confirmation = pin) => ({
    pin,
    confirmation,
    currentPassword: 'x',
  });

  it.each(['123', '1111', '1234', '12a4', '1234567'])('rechaza %s', (pin) => {
    expect(paths(pinFormSchema.safeParse(form(pin)))).toContain('pin');
  });

  it('acepta uno válido y exige que se repita igual', () => {
    expect(pinFormSchema.safeParse(form('2580')).success).toBe(true);
    expect(paths(pinFormSchema.safeParse(form('2580', '2581')))).toEqual([
      'confirmation',
    ]);
  });
});
