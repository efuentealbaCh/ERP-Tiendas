import {
  BUSINESS_STATUSES,
  PAGE_LIMIT_MAX,
  type BusinessStatus,
  type ChangeBusinessStatusRequest,
  type CreateBusinessRequest,
  type InviteOwnerRequest,
  type PlatformBusinessQuery,
} from '@app/types';
import { cleanLine, cleanText } from '@app/utils';
import { Transform } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { EmailField } from '../../http/email-field';

const MAX_NAME = 100;
const MAX_REASON = 500;
const MAX_SEARCH = 100;
const MAX_CURSOR_INPUT = 200;
/** Holgado: el RUT se comprueba aparte y responde `INVALID_RUT`. */
const MAX_RUT_INPUT = 32;

const TEXT = { message: 'Es obligatorio y debe ser texto.' };
const TOO_LONG = { message: 'Es demasiado largo.' };
const REQUIRED = { message: 'Es obligatorio.' };
const LIMIT = { message: `Debe ser un número entre 1 y ${PAGE_LIMIT_MAX}.` };

const optional = () => ValidateIf((_object, value) => value !== undefined);

// Los decoradores se evalúan de abajo hacia arriba: primero el tipo.
export class CreateBusinessDto implements CreateBusinessRequest {
  @MaxLength(MAX_NAME, TOO_LONG)
  @MinLength(1, REQUIRED)
  @IsString(TEXT)
  @Transform(({ value }) => cleanLine(value as unknown))
  name!: string;

  @MaxLength(MAX_RUT_INPUT, TOO_LONG)
  @IsString(TEXT)
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  rut?: string | null;

  @EmailField()
  ownerEmail!: string;
}

export class ChangeBusinessStatusDto implements ChangeBusinessStatusRequest {
  @MaxLength(MAX_REASON, TOO_LONG)
  @IsString(TEXT)
  @optional()
  @Transform(({ value }) => cleanText(value as unknown))
  reason?: string;
}

export class InviteOwnerDto implements InviteOwnerRequest {
  @EmailField()
  email!: string;
}

/** Los filtros llegan en la cadena de consulta: todo es texto. */
export class PlatformBusinessQueryDto implements PlatformBusinessQuery {
  @MaxLength(MAX_CURSOR_INPUT, { message: 'No es un cursor válido.' })
  @IsString({ message: 'No es un cursor válido.' })
  @optional()
  cursor?: string;

  @Max(PAGE_LIMIT_MAX, LIMIT)
  @Min(1, LIMIT)
  @IsInt(LIMIT)
  @optional()
  @Transform(({ value }) =>
    typeof value === 'string' && /^\d{1,4}$/.test(value)
      ? Number(value)
      : (value as unknown),
  )
  limit?: number;

  @IsIn(BUSINESS_STATUSES, { message: 'No es un valor admitido.' })
  @optional()
  status?: BusinessStatus;

  @MaxLength(MAX_SEARCH, TOO_LONG)
  @IsString(TEXT)
  @optional()
  @Transform(({ value }) => cleanLine(value as unknown))
  q?: string;
}
