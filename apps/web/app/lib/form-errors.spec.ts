import type { ApiErrorCode } from '@app/types';
import { describe, expect, it } from 'vitest';
import { ApiError } from './api';
import { errorMessage, toFormErrors } from './form-errors';

const error = (code: ApiErrorCode, details?: unknown) =>
  new ApiError(400, code, `msg ${code}`, details);

describe('toFormErrors', () => {
  it.each([
    ['CURRENT_PASSWORD_INVALID', 'currentPassword'],
    ['WEAK_PASSWORD', 'newPassword'],
    ['WEAK_PIN', 'pin'],
    ['INVALID_RUT', 'rut'],
    ['STORE_NAME_TAKEN', 'name'],
    ['CATEGORY_NAME_TAKEN', 'name'],
    ['PRODUCT_NAME_TAKEN', 'name'],
    ['SERVICE_NAME_TAKEN', 'name'],
    ['SKU_TAKEN', 'sku'],
    ['CATEGORY_INACTIVE', 'categoryId'],
    ['INVALID_TIMEZONE', 'timezone'],
    ['REASON_REQUIRED', 'reason'],
  ] as const)('pone %s en el campo %s', (code, field) => {
    expect(toFormErrors(error(code), [field])).toEqual({
      fields: [{ name: field, message: `msg ${code}` }],
      general: null,
    });
  });

  it('elige el campo de clave que tiene el formulario', () => {
    expect(
      toFormErrors(error('WEAK_PASSWORD'), ['password']).fields[0]?.name,
    ).toBe('password');
  });

  it('reparte VALIDATION_FAILED por campo', () => {
    const failed = error('VALIDATION_FAILED', {
      fields: [{ path: 'email', message: 'No es un correo válido.' }],
    });
    expect(toFormErrors(failed, ['email'])).toEqual({
      fields: [{ name: 'email', message: 'No es un correo válido.' }],
      general: null,
    });
  });

  it('muestra como general lo que no tiene campo', () => {
    expect(toFormErrors(error('LAST_OWNER'), ['name']).general).toBe(
      'msg LAST_OWNER',
    );
    const failed = error('VALIDATION_FAILED', {
      fields: [{ path: 'otro', message: 'Mal.' }],
    });
    expect(toFormErrors(failed, ['email']).general).toBe(
      'msg VALIDATION_FAILED',
    );
  });

  it('no repite el texto de un error que no es de la api', () => {
    expect(errorMessage(new Error('TypeError interno'))).toBe(
      'Algo salió mal. Inténtalo de nuevo.',
    );
  });
});
