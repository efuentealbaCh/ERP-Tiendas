import {
  ROLES,
  type AcceptInvitationRequest,
  type CreateInvitationRequest,
  type InvitationPreviewRequest,
  type Role,
} from '@app/types';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  Matches,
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
