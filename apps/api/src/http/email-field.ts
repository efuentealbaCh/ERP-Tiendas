import { EMAIL_ADDRESS_PATTERN } from '@app/types';
import { Transform } from 'class-transformer';
import { IsEmail, IsString, Matches, MaxLength } from 'class-validator';
import { MAX_EMAIL_LENGTH, normalizeEmail } from './email';

const INVALID = { message: 'No es un correo válido.' };

/** Decorador de un correo al que se le va a enviar algo: se normaliza antes. */
export function EmailField(): PropertyDecorator {
  const decorators = [
    // En el orden en que se aplican: el primero que falla da el mensaje.
    Transform(({ value }) =>
      typeof value === 'string' ? normalizeEmail(value) : (value as unknown),
    ),
    IsString({ message: 'Es obligatorio y debe ser texto.' }),
    MaxLength(MAX_EMAIL_LENGTH, INVALID),
    IsEmail({}, INVALID),
    Matches(EMAIL_ADDRESS_PATTERN, INVALID),
  ];
  return (target, property) => {
    for (const decorate of decorators) decorate(target, property as string);
  };
}
