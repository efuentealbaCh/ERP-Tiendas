import type {
  ChangePasswordRequest,
  LoginRequest,
  PasswordResetConfirmRequest,
  PasswordResetPreviewRequest,
  PasswordResetRequest,
} from '@app/types';
import { cleanLine } from '@app/utils';
import { Transform } from 'class-transformer';
import {
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';

/**
 * Tope de lo que se acepta como clave. Es holgado respecto de
 * `PASSWORD_MAX_LENGTH`, que se mide después de normalizar y responde
 * `WEAK_PASSWORD`; este solo evita calcular el hash de textos enormes.
 */
const MAX_PASSWORD_INPUT = 1_024;
const MAX_EMAIL_INPUT = 320;
/** Holgado: un token de la api no pasa de 80 caracteres. */
const MAX_TOKEN_INPUT = 200;
const MAX_NAME = 100;

const TEXT = { message: 'Es obligatorio y debe ser texto.' };
const TOO_LONG = { message: 'Es demasiado largo.' };
const REQUIRED = { message: 'Es obligatorio.' };

/** Combina decoradores, en el orden en que se aplican. */
function compose(...decorators: PropertyDecorator[]): PropertyDecorator {
  return (target, property) => {
    for (const decorate of decorators) decorate(target, property);
  };
}

/** Un token recibido en el cuerpo; si sirve o no, lo dice el servicio. */
export const TokenField = () =>
  compose(
    IsString(TEXT),
    MinLength(1, REQUIRED),
    MaxLength(MAX_TOKEN_INPUT, TOO_LONG),
  );

export const PasswordField = () =>
  compose(
    IsString(TEXT),
    MinLength(1, REQUIRED),
    MaxLength(MAX_PASSWORD_INPUT, TOO_LONG),
  );

/** El nombre de una persona; puede faltar, pero no venir vacío ni en `null`. */
export const NameField = () =>
  compose(
    Transform(({ value }) => cleanLine(value as unknown)),
    ValidateIf((_object, value) => value !== undefined),
    IsString(TEXT),
    MinLength(1, REQUIRED),
    MaxLength(MAX_NAME, TOO_LONG),
  );

/** Un correo con el que solo se busca una cuenta: no se exige su forma. */
const LookupEmailField = () =>
  compose(
    IsString(TEXT),
    MinLength(1, REQUIRED),
    MaxLength(MAX_EMAIL_INPUT, TOO_LONG),
    // PostgreSQL no admite el carácter nulo en un texto.
    // eslint-disable-next-line no-control-regex -- se rechazan los de control
    Matches(/^[^\u0000-\u001f\u007f]*$/, {
      message: 'Tiene caracteres no válidos.',
    }),
  );

export class LoginDto implements LoginRequest {
  @LookupEmailField()
  email!: string;

  @PasswordField()
  password!: string;
}

export class ChangePasswordDto implements ChangePasswordRequest {
  @PasswordField()
  currentPassword!: string;

  @PasswordField()
  newPassword!: string;
}

export class PasswordResetRequestDto implements PasswordResetRequest {
  @LookupEmailField()
  email!: string;
}

export class PasswordResetPreviewDto implements PasswordResetPreviewRequest {
  @TokenField()
  token!: string;
}

export class PasswordResetConfirmDto implements PasswordResetConfirmRequest {
  @TokenField()
  token!: string;

  @PasswordField()
  password!: string;

  /** Obligatorio solo al activar un operador. */
  @NameField()
  name?: string;
}
