/** Validación de los cuerpos con los DTO de `class-validator`. */
import type { ValidationFailedDetails } from '@app/types';
import { plainToInstance } from 'class-transformer';
import { validateSync, type ValidationError } from 'class-validator';
import { apiError } from './api-error';

type Field = ValidationFailedDetails['fields'][number];

/** El nombre del campo lo elige el cliente: se acorta antes de repetirlo. */
const MAX_PATH = 60;

function invalid(fields: Field[]) {
  return apiError(400, 'VALIDATION_FAILED', 'Revisa los datos enviados.', {
    fields,
  } satisfies ValidationFailedDetails);
}

/** Un problema por campo. Nunca incluye el valor enviado. */
function toField(error: ValidationError): Field {
  const constraints = error.constraints ?? {};
  return {
    path: error.property.slice(0, MAX_PATH),
    // Este mensaje lo pone la librería, en inglés.
    message: constraints.whitelistValidation
      ? 'Este campo no se admite.'
      : (Object.values(constraints)[0] ?? 'El valor no es válido.'),
  };
}

/**
 * Convierte el cuerpo en el DTO. Rechaza los campos que el DTO no declara. Los
 * mensajes en español van en cada decorador.
 *
 * @throws {ApiError} 400 `VALIDATION_FAILED`.
 */
export function parseBody<T extends object>(
  dto: new () => T,
  body: unknown,
): T {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw invalid([{ path: '', message: 'Envía un objeto JSON.' }]);
  }
  const instance = plainToInstance(dto, body);
  const errors = validateSync(instance, {
    whitelist: true,
    forbidNonWhitelisted: true,
    // Con esto el primer decorador que falla (el de abajo) da el mensaje.
    stopAtFirstError: true,
  });
  if (errors.length > 0) throw invalid(errors.map(toField));
  return instance;
}
