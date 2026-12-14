/**
 * Esquemas Zod y límites compartidos entre la API y la web.
 *
 * `jitless: true` evita `new Function`, que la CSP estricta de la web bloquea.
 */
import {
  AUDIT_ACTIONS,
  AUDIT_ENTITIES,
  BUSINESS_STATUSES,
  EMAIL_ADDRESS_PATTERN,
  PAGE_LIMIT_MAX,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  ROLES,
  type AcceptInvitationRequest,
  type AuditQuery,
  type ChangeBusinessStatusRequest,
  type ChangePasswordRequest,
  type CreateBusinessRequest,
  type CreateInvitationRequest,
  type CreateStoreRequest,
  type InvitationPreviewRequest,
  type InviteOwnerRequest,
  type LoginRequest,
  type PasswordResetConfirmRequest,
  type PasswordResetPreviewRequest,
  type PasswordResetRequest,
  type PlatformBusinessQuery,
  type SetModuleRequest,
  type SetPinRequest,
  type SwitchCashierRequest,
  type UpdateBusinessRequest,
  type UpdateMemberRequest,
  type UpdateStoreRequest,
} from '@app/types';
import { z } from 'zod';
import { checkPin } from './pin.js';
import { normalizeRut } from './rut.js';
import { cleanLine, cleanText } from './text.js';

z.config({ jitless: true });

export const MAX_EMAIL_LENGTH = 254;
export const MAX_EMAIL_INPUT = 320;
export const MAX_PERSON_NAME = 100;
export const MAX_BUSINESS_NAME = 100;
export const MAX_STORE_NAME = 80;
export const MAX_ADDRESS = 200;
export const MAX_REASON = 500;
export const MAX_SEARCH = 100;
export const MAX_CURSOR_INPUT = 200;
/** Holgado respecto a `PASSWORD_MAX_LENGTH`, que se mide tras NFKC en el servicio. */
export const MAX_PASSWORD_INPUT = 1_024;
/** Holgado: un token de la api no pasa de 80 caracteres. */
export const MAX_TOKEN_INPUT = 200;
/** Holgado: el RUT se comprueba aparte y responde `INVALID_RUT`. */
export const MAX_RUT_INPUT = 32;
/** Holgado: la zona se comprueba aparte y responde `INVALID_TIMEZONE`. */
export const MAX_TIMEZONE_INPUT = 100;
/** Holgado: la forma del PIN la comprueba el servicio (`WEAK_PIN`). */
export const MAX_PIN_INPUT = 20;
/** Holgado: ningún negocio pequeño llega a tantos locales. */
export const MAX_STORES = 100;

const TEXT = 'Es obligatorio y debe ser texto.';
const TOO_LONG = 'Es demasiado largo.';
const REQUIRED = 'Es obligatorio.';
const REVISION = 'Es obligatoria y debe ser un número.';
const INVALID_EMAIL = 'No es un correo válido.';
const INVALID_ID = 'No es un identificador válido.';
const INVALID_OPTION = 'No es un valor admitido.';
const ROLE_LIST = 'Elige al menos un rol válido.';
const STORE_LIST = 'No es una lista de locales válida.';
const LIMIT_MSG = `Debe ser un número entre 1 y ${PAGE_LIMIT_MAX}.`;
const CURSOR_MSG = 'No es un cursor válido.';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// PostgreSQL no admite caracteres de control ni NUL en texto de búsqueda.
// eslint-disable-next-line no-control-regex -- se rechazan los de control
const NO_CONTROL_CHARS = /^[^\u0000-\u001f\u007f]*$/;

/** Sin espacios en los bordes y en minúsculas (`users_email_normalized_check`). */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

const strictEmailValidator = z
  .email()
  .max(MAX_EMAIL_LENGTH)
  .regex(EMAIL_ADDRESS_PATTERN);

/** Valida y normaliza un correo al que se le puede enviar un mensaje. */
export function parseEmail(value: string): string | null {
  const email = normalizeEmail(value);
  return strictEmailValidator.safeParse(email).success ? email : null;
}

/** `AAAA-MM-DD` de un día que existe, desde el año 1000. */
export function isCalendarDay(value: string): boolean {
  if (!/^[1-9]\d{3}-\d\d-\d\d$/.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(value);
}

/** Largo en puntos de código tras normalizar a NFKC, igual en API y web. */
export function newPasswordProblem(password: string): string | null {
  const length = [...password.normalize('NFKC')].length;
  if (length < PASSWORD_MIN_LENGTH) {
    return `Usa al menos ${PASSWORD_MIN_LENGTH} caracteres`;
  }
  return length > PASSWORD_MAX_LENGTH
    ? `Usa como máximo ${PASSWORD_MAX_LENGTH} caracteres`
    : null;
}

/** Correo normalizado para invitaciones, dueños y envíos reales. */
export const emailSchema = z
  .string({ error: TEXT })
  .transform((value) => normalizeEmail(value))
  .pipe(
    z
      .email({ error: INVALID_EMAIL })
      .max(MAX_EMAIL_LENGTH, INVALID_EMAIL)
      .regex(EMAIL_ADDRESS_PATTERN, INVALID_EMAIL),
  );

/** Correo usado solo para buscar una cuenta (login, solicitud de recuperación). */
export const lookupEmailSchema = z
  .string({ error: TEXT })
  .min(1, REQUIRED)
  .max(MAX_EMAIL_INPUT, TOO_LONG)
  .regex(NO_CONTROL_CHARS, 'Tiene caracteres no válidos.');

/** Clave ya existente o que el servicio validará luego con `WEAK_PASSWORD`. */
export const passwordInputSchema = z
  .string({ error: TEXT })
  .min(1, REQUIRED)
  .max(MAX_PASSWORD_INPUT, TOO_LONG);

/** Clave nueva validada en formularios con las mismas reglas de largo que la API. */
export const newPasswordSchema = z.string().superRefine((value, context) => {
  const message = newPasswordProblem(value);
  if (message) context.addIssue({ code: 'custom', message });
});

export const tokenInputSchema = z
  .string({ error: TEXT })
  .min(1, REQUIRED)
  .max(MAX_TOKEN_INPUT, TOO_LONG);

/** Texto de una línea limpiado con `cleanLine`. */
export function cleanedLineSchema(
  max: number,
  messages: { required?: string; tooLong?: string } = {},
) {
  return z
    .string({ error: TEXT })
    .transform((value) => cleanLine(value))
    .pipe(
      z
        .string()
        .min(1, messages.required ?? REQUIRED)
        .max(max, messages.tooLong ?? TOO_LONG),
    );
}

/** Texto multilínea opcional limpiado con `cleanText`. */
export function cleanedTextSchema(max: number, tooLong = TOO_LONG) {
  return z
    .string({ error: TEXT })
    .transform((value) => cleanText(value))
    .pipe(z.string().max(max, tooLong));
}

export const personNameSchema = cleanedLineSchema(MAX_PERSON_NAME);

export const revisionSchema = z.int({ error: REVISION }).min(1, REVISION);

export const uuidSchema = z
  .string({ error: INVALID_ID })
  .regex(UUID_PATTERN, INVALID_ID);

export const calendarDaySchema = z
  .string({ error: 'Debe ser una fecha válida (AAAA-MM-DD).' })
  .refine(isCalendarDay, 'Debe ser una fecha válida (AAAA-MM-DD).');

export const pageLimitSchema = z.preprocess(
  (value) =>
    typeof value === 'string' && /^\d{1,4}$/.test(value)
      ? Number(value)
      : value,
  z.int({ error: LIMIT_MSG }).min(1, LIMIT_MSG).max(PAGE_LIMIT_MAX, LIMIT_MSG),
);

export const optionalRutFormSchema = z
  .string()
  .trim()
  .refine((value) => value === '' || normalizeRut(value) !== null, {
    message: 'El RUT no es válido',
  });

const PIN_PROBLEMS = {
  format: 'El PIN tiene de 4 a 6 dígitos',
  trivial: 'No uses dígitos repetidos (1111) ni seguidos (1234)',
};

export const pinStrictSchema = z.string().superRefine((value, context) => {
  const reason = checkPin(value);
  if (reason) {
    context.addIssue({ code: 'custom', message: PIN_PROBLEMS[reason] });
  }
});

const roleListSchema = z
  .array(z.enum(ROLES, { error: ROLE_LIST }), { error: ROLE_LIST })
  .min(1, ROLE_LIST)
  .max(ROLES.length * 2, ROLE_LIST);

const storeIdListSchema = z
  .array(z.string({ error: STORE_LIST }).regex(UUID_PATTERN, STORE_LIST), {
    error: STORE_LIST,
  })
  .max(MAX_STORES, STORE_LIST);

const nullableRutInput = z
  .union([z.null(), z.string({ error: TEXT }).max(MAX_RUT_INPUT, TOO_LONG)])
  .optional();

const nullableAddressInput = z
  .union([
    z.null(),
    z
      .string({ error: TEXT })
      .transform((value) => cleanLine(value))
      .pipe(z.string().max(MAX_ADDRESS, TOO_LONG)),
  ])
  .optional();

// --- Auth ---

export const loginRequestSchema: z.ZodType<LoginRequest> = z.strictObject({
  email: lookupEmailSchema,
  password: passwordInputSchema,
});

export const changePasswordRequestSchema: z.ZodType<ChangePasswordRequest> =
  z.strictObject({
    currentPassword: passwordInputSchema,
    newPassword: passwordInputSchema,
  });

export const passwordResetRequestSchema: z.ZodType<PasswordResetRequest> =
  z.strictObject({
    email: lookupEmailSchema,
  });

export const passwordResetPreviewRequestSchema: z.ZodType<PasswordResetPreviewRequest> =
  z.strictObject({
    token: tokenInputSchema,
  });

export const passwordResetConfirmRequestSchema: z.ZodType<PasswordResetConfirmRequest> =
  z.strictObject({
    token: tokenInputSchema,
    password: passwordInputSchema,
    name: personNameSchema.optional(),
  });

// --- Businesses ---

export const updateBusinessRequestSchema: z.ZodType<UpdateBusinessRequest> =
  z.strictObject({
    name: cleanedLineSchema(MAX_BUSINESS_NAME).optional(),
    rut: nullableRutInput,
    revision: revisionSchema,
  });

export const setModuleRequestSchema: z.ZodType<SetModuleRequest> =
  z.strictObject({
    enabled: z.boolean({
      error: 'Es obligatorio y debe ser verdadero o falso.',
    }),
  });

// --- Stores ---

export const createStoreRequestSchema: z.ZodType<CreateStoreRequest> =
  z.strictObject({
    name: cleanedLineSchema(MAX_STORE_NAME),
    address: nullableAddressInput,
    timezone: z
      .string({ error: TEXT })
      .max(MAX_TIMEZONE_INPUT, TOO_LONG)
      .optional(),
  });

export const updateStoreRequestSchema: z.ZodType<UpdateStoreRequest> =
  z.strictObject({
    name: cleanedLineSchema(MAX_STORE_NAME).optional(),
    address: nullableAddressInput,
    timezone: z
      .string({ error: TEXT })
      .max(MAX_TIMEZONE_INPUT, TOO_LONG)
      .optional(),
    active: z.boolean({ error: 'Debe ser verdadero o falso.' }).optional(),
    revision: revisionSchema,
  });

// --- Members & Invitations ---

export const createInvitationRequestSchema: z.ZodType<CreateInvitationRequest> =
  z.strictObject({
    email: emailSchema,
    roles: roleListSchema,
    storeIds: storeIdListSchema,
  });

export const updateMemberRequestSchema: z.ZodType<UpdateMemberRequest> =
  z.strictObject({
    roles: roleListSchema.optional(),
    storeIds: storeIdListSchema.optional(),
    active: z.boolean({ error: 'Debe ser verdadero o falso.' }).optional(),
    revision: revisionSchema,
  });

export const setPinRequestSchema: z.ZodType<SetPinRequest> = z.strictObject({
  pin: z.string({ error: TEXT }).max(MAX_PIN_INPUT, TOO_LONG),
  currentPassword: passwordInputSchema,
});

export const switchCashierRequestSchema: z.ZodType<SwitchCashierRequest> =
  z.strictObject({
    membershipId: z.string({ error: TEXT }).max(64, 'No es válido.'),
    pin: z.string({ error: TEXT }).max(MAX_PIN_INPUT, TOO_LONG),
  });

export const invitationPreviewRequestSchema: z.ZodType<InvitationPreviewRequest> =
  z.strictObject({
    token: tokenInputSchema,
  });

export const acceptInvitationRequestSchema: z.ZodType<AcceptInvitationRequest> =
  z.strictObject({
    token: tokenInputSchema,
    password: passwordInputSchema,
    name: personNameSchema.optional(),
  });

// --- Platform ---

export const createBusinessRequestSchema: z.ZodType<CreateBusinessRequest> =
  z.strictObject({
    name: cleanedLineSchema(MAX_BUSINESS_NAME),
    rut: nullableRutInput,
    ownerEmail: emailSchema,
  });

export const changeBusinessStatusRequestSchema: z.ZodType<ChangeBusinessStatusRequest> =
  z.strictObject({
    reason: cleanedTextSchema(MAX_REASON).optional(),
  });

export const inviteOwnerRequestSchema: z.ZodType<InviteOwnerRequest> =
  z.strictObject({
    email: emailSchema,
  });

export const platformBusinessQuerySchema: z.ZodType<PlatformBusinessQuery> =
  z.strictObject({
    cursor: z
      .string({ error: CURSOR_MSG })
      .max(MAX_CURSOR_INPUT, CURSOR_MSG)
      .optional(),
    limit: pageLimitSchema.optional(),
    status: z.enum(BUSINESS_STATUSES, { error: INVALID_OPTION }).optional(),
    q: z
      .string({ error: TEXT })
      .transform((value) => cleanLine(value))
      .pipe(z.string().max(MAX_SEARCH, TOO_LONG))
      .optional(),
  });

// --- Audit ---

export const auditQuerySchema: z.ZodType<AuditQuery> = z.strictObject({
  cursor: z
    .string({ error: CURSOR_MSG })
    .max(MAX_CURSOR_INPUT, CURSOR_MSG)
    .optional(),
  limit: pageLimitSchema.optional(),
  storeId: uuidSchema.optional(),
  entity: z.enum(AUDIT_ENTITIES, { error: INVALID_OPTION }).optional(),
  entityId: uuidSchema.optional(),
  action: z.enum(AUDIT_ACTIONS, { error: INVALID_OPTION }).optional(),
  from: calendarDaySchema.optional(),
  to: calendarDaySchema.optional(),
});
