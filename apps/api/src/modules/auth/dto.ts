import type { ChangePasswordRequest, LoginRequest } from '@app/types';
import { IsString, Matches, MaxLength, MinLength } from 'class-validator';

/**
 * Tope de lo que se acepta como clave. Es holgado respecto de
 * `PASSWORD_MAX_LENGTH`, que se mide después de normalizar y responde
 * `WEAK_PASSWORD`; este solo evita calcular el hash de textos enormes.
 */
const MAX_PASSWORD_INPUT = 1_024;
const MAX_EMAIL_INPUT = 320;

const TEXT = { message: 'Es obligatorio y debe ser texto.' };
const TOO_LONG = { message: 'Es demasiado largo.' };
const REQUIRED = { message: 'Es obligatorio.' };

// Los decoradores se evalúan de abajo hacia arriba: primero el tipo.
export class LoginDto implements LoginRequest {
  // PostgreSQL no admite el carácter nulo en un texto.
  // eslint-disable-next-line no-control-regex -- se rechazan los de control
  @Matches(/^[^\u0000-\u001f\u007f]*$/, {
    message: 'Tiene caracteres no válidos.',
  })
  @MaxLength(MAX_EMAIL_INPUT, TOO_LONG)
  @MinLength(1, REQUIRED)
  @IsString(TEXT)
  email!: string;

  @MaxLength(MAX_PASSWORD_INPUT, TOO_LONG)
  @MinLength(1, REQUIRED)
  @IsString(TEXT)
  password!: string;
}

export class ChangePasswordDto implements ChangePasswordRequest {
  @MaxLength(MAX_PASSWORD_INPUT, TOO_LONG)
  @MinLength(1, REQUIRED)
  @IsString(TEXT)
  currentPassword!: string;

  @MaxLength(MAX_PASSWORD_INPUT, TOO_LONG)
  @MinLength(1, REQUIRED)
  @IsString(TEXT)
  newPassword!: string;
}
