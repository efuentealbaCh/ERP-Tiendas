import { describe, expect, it } from 'vitest';
import { ApiError } from './api';
import { toBetterAuthApiError } from './auth-client';

describe('toBetterAuthApiError', () => {
  it('traduce errores propios de Better Auth a codigos estables en espanol', () => {
    const login = toBetterAuthApiError({
      status: 401,
      code: 'INVALID_EMAIL_OR_PASSWORD',
      message: 'Invalid email or password',
    });
    expect(login).toBeInstanceOf(ApiError);
    expect(login).toMatchObject({
      status: 401,
      code: 'INVALID_CREDENTIALS',
      message: 'El correo o la clave no son correctos.',
    });

    const pwd = toBetterAuthApiError({
      status: 400,
      code: 'INVALID_PASSWORD',
      message: 'Invalid password',
    });
    expect(pwd).toMatchObject({
      status: 400,
      code: 'CURRENT_PASSWORD_INVALID',
    });
  });

  it('conserva errores del ERP devueltos por guards de /api/auth', () => {
    const err = toBetterAuthApiError({
      status: 403,
      code: 'ACCOUNT_REQUIRED',
      message: 'Esta acción necesita que ingreses con tu cuenta.',
    });
    expect(err).toMatchObject({
      status: 403,
      code: 'ACCOUNT_REQUIRED',
      message: 'Esta acción necesita que ingreses con tu cuenta.',
    });
  });

  it('traduce fallos de red y 503', () => {
    expect(toBetterAuthApiError(null)).toMatchObject({
      status: 0,
      code: 'NETWORK_ERROR',
    });
    expect(toBetterAuthApiError({ status: 503 })).toMatchObject({
      status: 503,
      code: 'SERVICE_UNAVAILABLE',
    });
  });
});
