import { loginRequestSchema } from '@app/utils';
import { describe, expect, it } from 'bun:test';
import { ApiError } from './api-error';
import { parseBody } from './validate';

describe('parseBody (Zod)', () => {
  it('rechaza cuerpos que no son objetos JSON', () => {
    for (const bad of [null, undefined, 'texto', 123, []]) {
      expect(() => parseBody(loginRequestSchema, bad)).toThrow(ApiError);
    }
  });

  it('rechaza campos no declarados como VALIDATION_FAILED', () => {
    try {
      parseBody(loginRequestSchema, {
        email: 'ana@ejemplo.cl',
        password: 'clave',
        extraField: 'no-permitido',
      });
      throw new Error('Debió fallar');
    } catch (error) {
      expect(error).toBeInstanceOf(ApiError);
      const apiErr = error as ApiError;
      expect(apiErr.statusCode).toBe(400);
      expect(apiErr.code).toBe('VALIDATION_FAILED');
      expect(apiErr.details).toEqual({
        fields: [{ path: 'extraField', message: 'Este campo no se admite.' }],
      });
    }
  });
});
