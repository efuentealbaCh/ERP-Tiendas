import {
  AUDIT_ACTIONS,
  AUDIT_ENTITIES,
  PAGE_LIMIT_MAX,
  type AuditAction,
  type AuditEntity,
  type AuditQuery,
} from '@app/types';
import { Transform } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateBy,
  ValidateIf,
} from 'class-validator';

const MAX_CURSOR_INPUT = 200;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ID = { message: 'No es un identificador válido.' };
const LIMIT = {
  message: `Debe ser un número entre 1 y ${PAGE_LIMIT_MAX}.`,
};
const UNKNOWN = { message: 'No es un valor admitido.' };

const optional = () => ValidateIf((_object, value) => value !== undefined);

/** `AAAA-MM-DD` de un día que existe, desde el año 1000. */
function isCalendarDay(value: unknown): boolean {
  if (typeof value !== 'string' || !/^[1-9]\d{3}-\d\d-\d\d$/.test(value)) {
    return false;
  }
  const time = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(value);
}

const calendarDay = () =>
  ValidateBy(
    { name: 'isCalendarDay', validator: { validate: isCalendarDay } },
    { message: 'Debe ser una fecha válida (AAAA-MM-DD).' },
  );

/** Los filtros llegan en la cadena de consulta: todo es texto. */
export class AuditQueryDto implements AuditQuery {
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

  @Matches(UUID, ID)
  @optional()
  storeId?: string;

  @IsIn(AUDIT_ENTITIES, UNKNOWN)
  @optional()
  entity?: AuditEntity;

  @Matches(UUID, ID)
  @optional()
  entityId?: string;

  @IsIn(AUDIT_ACTIONS, UNKNOWN)
  @optional()
  action?: AuditAction;

  @calendarDay()
  @optional()
  from?: string;

  @calendarDay()
  @optional()
  to?: string;
}
