import {
  ROLES,
  type AcceptInvitationRequest,
  type CreateInvitationRequest,
  type InvitationPreviewRequest,
  type Role,
  type SetPinRequest,
  type SwitchCashierRequest,
  type UpdateMemberRequest,
} from '@app/types';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsString,
  Matches,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { EmailField } from '../../http/email-field';
import { NameField, PasswordField, TokenField } from '../auth/dto';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ROLE_LIST = { message: 'Elige al menos un rol válido.' };
const STORE_LIST = { message: 'No es una lista de locales válida.' };
/** Holgado: ningún negocio pequeño llega a tantos locales. */
const MAX_STORES = 100;

// Los decoradores se evalúan de abajo hacia arriba: primero el tipo.
export class CreateInvitationDto implements CreateInvitationRequest {
  @EmailField()
  email!: string;

  @IsIn(ROLES, { ...ROLE_LIST, each: true })
  // Con repetidos: el servicio los quita.
  @ArrayMaxSize(ROLES.length * 2, ROLE_LIST)
  @ArrayMinSize(1, ROLE_LIST)
  @IsArray(ROLE_LIST)
  roles!: Role[];

  @Matches(UUID, { ...STORE_LIST, each: true })
  @ArrayMaxSize(MAX_STORES, STORE_LIST)
  @IsArray(STORE_LIST)
  storeIds!: string[];
}

const REVISION = { message: 'Es obligatoria y debe ser un número.' };
/** Holgado: la forma del PIN la comprueba el servicio (`WEAK_PIN`). */
const MAX_PIN_INPUT = 20;
const PIN = { message: 'Es obligatorio y debe ser texto.' };

/** El campo puede faltar, pero no venir en `null`. */
const optional = () => ValidateIf((_object, value) => value !== undefined);

export class UpdateMemberDto implements UpdateMemberRequest {
  @IsIn(ROLES, { ...ROLE_LIST, each: true })
  @ArrayMaxSize(ROLES.length * 2, ROLE_LIST)
  @ArrayMinSize(1, ROLE_LIST)
  @IsArray(ROLE_LIST)
  @optional()
  roles?: Role[];

  @Matches(UUID, { ...STORE_LIST, each: true })
  @ArrayMaxSize(MAX_STORES, STORE_LIST)
  @IsArray(STORE_LIST)
  @optional()
  storeIds?: string[];

  @IsBoolean({ message: 'Debe ser verdadero o falso.' })
  @optional()
  active?: boolean;

  @Min(1, REVISION)
  @IsInt(REVISION)
  revision!: number;
}

export class SetPinDto implements SetPinRequest {
  @MaxLength(MAX_PIN_INPUT, { message: 'Es demasiado largo.' })
  @IsString(PIN)
  pin!: string;

  @PasswordField()
  currentPassword!: string;
}

export class SwitchCashierDto implements SwitchCashierRequest {
  @MaxLength(64, { message: 'No es válido.' })
  @IsString(PIN)
  membershipId!: string;

  @MaxLength(MAX_PIN_INPUT, { message: 'Es demasiado largo.' })
  @IsString(PIN)
  pin!: string;
}

export class InvitationPreviewDto implements InvitationPreviewRequest {
  @TokenField()
  token!: string;
}

export class AcceptInvitationDto implements AcceptInvitationRequest {
  @TokenField()
  token!: string;

  @PasswordField()
  password!: string;

  /** Solo hace falta con una cuenta nueva. */
  @NameField()
  name?: string;
}
