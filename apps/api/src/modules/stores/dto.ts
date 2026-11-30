import type { CreateStoreRequest, UpdateStoreRequest } from '@app/types';
import { cleanLine } from '@app/utils';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsString,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';

const MAX_NAME = 80;
const MAX_ADDRESS = 200;
/** Holgado: la zona se comprueba aparte y responde `INVALID_TIMEZONE`. */
const MAX_TIMEZONE_INPUT = 100;

const TEXT = { message: 'Es obligatorio y debe ser texto.' };
const TOO_LONG = { message: 'Es demasiado largo.' };
const REQUIRED = { message: 'Es obligatorio.' };
const REVISION = { message: 'Es obligatoria y debe ser un número.' };

/** El campo puede faltar, pero no venir en `null`. */
const optional = () => ValidateIf((_object, value) => value !== undefined);
const nullable = () =>
  ValidateIf((_object, value) => value !== undefined && value !== null);
const clean = () => Transform(({ value }) => cleanLine(value as unknown));

// Los decoradores se evalúan de abajo hacia arriba: primero el tipo.
export class CreateStoreDto implements CreateStoreRequest {
  @MaxLength(MAX_NAME, TOO_LONG)
  @MinLength(1, REQUIRED)
  @IsString(TEXT)
  @clean()
  name!: string;

  @MaxLength(MAX_ADDRESS, TOO_LONG)
  @IsString(TEXT)
  @nullable()
  @clean()
  address?: string | null;

  @MaxLength(MAX_TIMEZONE_INPUT, TOO_LONG)
  @IsString(TEXT)
  @optional()
  timezone?: string;
}

export class UpdateStoreDto implements UpdateStoreRequest {
  @MaxLength(MAX_NAME, TOO_LONG)
  @MinLength(1, REQUIRED)
  @IsString(TEXT)
  @optional()
  @clean()
  name?: string;

  @MaxLength(MAX_ADDRESS, TOO_LONG)
  @IsString(TEXT)
  @nullable()
  @clean()
  address?: string | null;

  @MaxLength(MAX_TIMEZONE_INPUT, TOO_LONG)
  @IsString(TEXT)
  @optional()
  timezone?: string;

  @IsBoolean({ message: 'Debe ser verdadero o falso.' })
  @optional()
  active?: boolean;

  @Min(1, REVISION)
  @IsInt(REVISION)
  revision!: number;
}
