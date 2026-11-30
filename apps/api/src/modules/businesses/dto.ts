import type { SetModuleRequest, UpdateBusinessRequest } from '@app/types';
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

const MAX_NAME = 100;
/** Holgado: el RUT se comprueba aparte y responde `INVALID_RUT`. */
const MAX_RUT_INPUT = 32;

const TEXT = { message: 'Es obligatorio y debe ser texto.' };
const TOO_LONG = { message: 'Es demasiado largo.' };
const REQUIRED = { message: 'Es obligatorio.' };
const REVISION = { message: 'Es obligatoria y debe ser un número.' };

// Los decoradores se evalúan de abajo hacia arriba: primero el tipo.
export class UpdateBusinessDto implements UpdateBusinessRequest {
  @MaxLength(MAX_NAME, TOO_LONG)
  @MinLength(1, REQUIRED)
  @IsString(TEXT)
  // Puede faltar, pero no venir en `null`.
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(({ value }) => cleanLine(value as unknown))
  name?: string;

  @MaxLength(MAX_RUT_INPUT, TOO_LONG)
  @IsString(TEXT)
  // `null` lo borra.
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  rut?: string | null;

  @Min(1, REVISION)
  @IsInt(REVISION)
  revision!: number;
}

export class SetModuleDto implements SetModuleRequest {
  @IsBoolean({ message: 'Es obligatorio y debe ser verdadero o falso.' })
  enabled!: boolean;
}
