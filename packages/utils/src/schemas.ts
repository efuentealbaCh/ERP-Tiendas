/**
 * Esquemas Zod y límites compartidos entre la API y la web.
 *
 * `jitless: true` evita `new Function`, que la CSP estricta de la web bloquea.
 */
import {
  AGENDA_DAYS_MAX,
  CATALOG_QUERY_MAX,
  CATEGORY_NAME_MAX,
  CUSTOMER_FILTERS,
  ITEM_KINDS,
  ITEM_NAME_MAX,
  MAX_BARCODES_PER_ITEM,
  MAX_PRICE,
  PRODUCT_UNITS,
  SERVICE_BUFFER_MAX,
  SERVICE_DURATION_MAX,
  SKU_MAX,
  STOCK_STATUSES,
  TAX_RATES,
  TRADE_DAYS,
  TRADE_GROUPS,
  type TradeDays,
  type TradeQuery,
  type AppointmentsQuery,
  type CustomersQuery,
  type SalesQuery,
  type StockQuery,
  type CatalogItemQuery,
  type CatalogLookupQuery,
  type CreateCategoryRequest,
  type CreateProductRequest,
  type CreateServiceRequest,
  type SetStorePriceRequest,
  type UpdateCategoryRequest,
  type UpdateProductRequest,
  type UpdateServiceRequest,
  AUDIT_ACTIONS,
  AUDIT_AREAS,
  AUDIT_ENTITIES,
  BUSINESS_STATUSES,
  EMAIL_ADDRESS_PATTERN,
  PAGE_LIMIT_MAX,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  ROLES,
  type AcceptInvitationRequest,
  type AuditArea,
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
import { normalizeBarcode } from './barcode.js';
import { checkPin } from './pin.js';
import { normalizeRut } from './rut.js';
import { cleanLine, cleanText, hasVisibleText } from './text.js';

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
  actorUserId: uuidSchema.optional(),
  area: z
    .enum(Object.keys(AUDIT_AREAS) as AuditArea[], { error: INVALID_OPTION })
    .optional(),
  entity: z.enum(AUDIT_ENTITIES, { error: INVALID_OPTION }).optional(),
  entityId: uuidSchema.optional(),
  action: z.enum(AUDIT_ACTIONS, { error: INVALID_OPTION }).optional(),
  from: calendarDaySchema.optional(),
  to: calendarDaySchema.optional(),
});

// --- Dashboard ---

export const tradeQuerySchema: z.ZodType<TradeQuery> = z.strictObject({
  days: z.preprocess(
    (value) => (typeof value === 'string' ? Number(value) : value),
    z.literal([...TRADE_DAYS] as TradeDays[], { error: INVALID_OPTION }),
  ),
  by: z.enum(TRADE_GROUPS, { error: INVALID_OPTION }).optional(),
});

// --- Catalog ---

/** Holgado: lleva el `sort_key` de un nombre de 120 caracteres, en UTF-8 y base64url. */
export const MAX_CATALOG_CURSOR_INPUT = 2_048;
/** Holgado: un código inválido no es error, da una página vacía o 404. */
export const MAX_BARCODE_INPUT = 32;
/** Mayor stock mínimo en unidad base (gramos o mililitros incluidos). */
export const MAX_MIN_STOCK = 999_999_999;

const SKU_PATTERN = new RegExp(`^[A-Z0-9][A-Z0-9._/-]{0,${SKU_MAX - 1}}$`);
const BOOLEAN = 'Debe ser verdadero o falso.';
const NO_VISIBLE_TEXT = 'Escribe un nombre con letras o números.';

/**
 * Nombre de una línea: `cleanLine`, al menos un carácter visible y largo
 * máximo, en ese orden.
 */
export function visibleNameSchema(max: number) {
  return z
    .string({ error: TEXT })
    .transform((value) => cleanLine(value))
    .pipe(
      z
        .string()
        .min(1, REQUIRED)
        .refine(hasVisibleText, NO_VISIBLE_TEXT)
        .max(max, TOO_LONG),
    );
}

/** Monto entero en CLP, de 0 a `MAX_PRICE`. */
export const priceSchema = z
  .int({ error: 'Debe ser un monto entero en pesos.' })
  .min(0, 'No puede ser negativo.')
  .max(MAX_PRICE, 'Es demasiado alto.');

const taxRateSchema = z.union(
  TAX_RATES.map((rate) => z.literal(rate)),
  { error: 'El IVA debe ser 19 o 0 (exento).' },
);

/** `sku` en mayúsculas; vacío o `null` lo quita. */
export const skuSchema = z.union([
  z.null(),
  z
    .string({ error: TEXT })
    .transform((value) => value.trim().toUpperCase())
    .pipe(
      z.union([
        z.literal('').transform(() => null),
        z
          .string()
          .max(SKU_MAX, TOO_LONG)
          .regex(
            SKU_PATTERN,
            'Usa letras, números y . _ / - (empieza con letra o número).',
          ),
      ]),
    ),
]);

/**
 * Lista completa de códigos de un producto, ya normalizados (D14). Un código
 * inválido o repetido tras normalizar (un UPC-A y su EAN-13, R11) se informa en
 * `barcodes.<índice>`.
 */
export const barcodeListSchema = z
  .array(z.string({ error: TEXT }).max(MAX_BARCODE_INPUT, TOO_LONG), {
    error: 'Debe ser una lista de códigos.',
  })
  .max(
    MAX_BARCODES_PER_ITEM,
    `Usa como máximo ${MAX_BARCODES_PER_ITEM} códigos.`,
  )
  .transform((codes, context) => {
    const seen = new Set<string>();
    const normalized: string[] = [];
    codes.forEach((code, index) => {
      const value = normalizeBarcode(code);
      if (!value) {
        context.addIssue({
          code: 'custom',
          path: [index],
          message:
            'No es un código de barras válido (EAN-8, EAN-13, UPC-A o UPC-E).',
        });
      } else if (seen.has(value)) {
        context.addIssue({
          code: 'custom',
          path: [index],
          message: 'Este código ya está en la lista.',
        });
      } else {
        seen.add(value);
        normalized.push(value);
      }
    });
    return normalized;
  });

const categoryIdSchema = z.union([z.null(), uuidSchema]);
const unitSchema = z.enum(PRODUCT_UNITS, { error: INVALID_OPTION });
const minStockSchema = z
  .int({ error: 'Debe ser un número entero.' })
  .min(0, 'No puede ser negativo.')
  .max(MAX_MIN_STOCK, 'Es demasiado alto.');
const costSchema = z.union([z.null(), priceSchema]);
const durationSchema = z
  .int({ error: 'Debe ser un número entero de minutos.' })
  .min(1, 'Debe durar al menos un minuto.')
  .max(SERVICE_DURATION_MAX, 'Es demasiado largo.');
const bufferSchema = z
  .int({ error: 'Debe ser un número entero de minutos.' })
  .min(0, 'No puede ser negativo.')
  .max(SERVICE_BUFFER_MAX, 'Es demasiado largo.');
const itemNameSchema = visibleNameSchema(ITEM_NAME_MAX);

export const createCategoryRequestSchema: z.ZodType<CreateCategoryRequest> =
  z.strictObject({ name: visibleNameSchema(CATEGORY_NAME_MAX) });

export const updateCategoryRequestSchema: z.ZodType<UpdateCategoryRequest> =
  z.strictObject({
    name: visibleNameSchema(CATEGORY_NAME_MAX).optional(),
    active: z.boolean({ error: BOOLEAN }).optional(),
    revision: revisionSchema,
  });

const productFields = {
  name: itemNameSchema,
  categoryId: categoryIdSchema.optional(),
  price: priceSchema,
  taxRate: taxRateSchema.optional(),
  sku: skuSchema.optional(),
  unit: unitSchema.optional(),
  minStock: minStockSchema.optional(),
  cost: costSchema.optional(),
  tracksExpiry: z.boolean({ error: BOOLEAN }).optional(),
  barcodes: barcodeListSchema.optional(),
};

const serviceFields = {
  name: itemNameSchema,
  categoryId: categoryIdSchema.optional(),
  price: z.union([z.null(), priceSchema]),
  taxRate: taxRateSchema.optional(),
  durationMinutes: durationSchema,
  bufferBeforeMinutes: bufferSchema.optional(),
  bufferAfterMinutes: bufferSchema.optional(),
  requiresDeposit: z.boolean({ error: BOOLEAN }).optional(),
};

export const createProductRequestSchema: z.ZodType<CreateProductRequest> =
  z.strictObject({ kind: z.literal('product'), ...productFields });

export const createServiceRequestSchema: z.ZodType<CreateServiceRequest> =
  z.strictObject({ kind: z.literal('service'), ...serviceFields });

/** Elige el esquema por `kind`: un servicio con `barcodes` falla (estricto). */
export const createCatalogItemRequestSchema = z.discriminatedUnion(
  'kind',
  [
    z.strictObject({ kind: z.literal('product'), ...productFields }),
    z.strictObject({ kind: z.literal('service'), ...serviceFields }),
  ],
  { error: 'Indica si es un producto o un servicio.' },
);

const editable = {
  active: z.boolean({ error: BOOLEAN }).optional(),
  revision: revisionSchema,
};

/** El `PATCH` de un producto: la api lo elige por el `kind` guardado. */
export const updateProductRequestSchema: z.ZodType<UpdateProductRequest> =
  z.strictObject({
    ...z.object(productFields).partial().shape,
    ...editable,
  });

export const updateServiceRequestSchema: z.ZodType<UpdateServiceRequest> =
  z.strictObject({
    ...z.object(serviceFields).partial().shape,
    ...editable,
  });

export const catalogItemQuerySchema: z.ZodType<CatalogItemQuery> =
  z.strictObject({
    cursor: z
      .string({ error: CURSOR_MSG })
      .max(MAX_CATALOG_CURSOR_INPUT, CURSOR_MSG)
      .optional(),
    limit: pageLimitSchema.optional(),
    q: z
      .string({ error: TEXT })
      .transform((value) => cleanLine(value))
      .pipe(z.string().max(CATALOG_QUERY_MAX, TOO_LONG))
      .optional(),
    barcode: z
      .string({ error: TEXT })
      .max(MAX_BARCODE_INPUT, TOO_LONG)
      .optional(),
    kind: z.enum(ITEM_KINDS, { error: INVALID_OPTION }).optional(),
    categoryId: z.union([z.literal('none'), uuidSchema]).optional(),
    active: z
      .enum(['true', 'false', 'all'], { error: INVALID_OPTION })
      .optional(),
  });

// --- Activity ---

/** El cursor lleva un `sort_key`: el mismo largo que en el catálogo. */
const sortKeyCursorSchema = z
  .string({ error: CURSOR_MSG })
  .max(MAX_CATALOG_CURSOR_INPUT, CURSOR_MSG)
  .optional();
const searchSchema = z
  .string({ error: TEXT })
  .transform((value) => cleanLine(value))
  .pipe(z.string().max(MAX_SEARCH, TOO_LONG))
  .optional();

export const stockQuerySchema: z.ZodType<StockQuery> = z.strictObject({
  cursor: sortKeyCursorSchema,
  limit: pageLimitSchema.optional(),
  q: searchSchema,
  categoryId: z.union([z.literal('none'), uuidSchema]).optional(),
  status: z.enum(STOCK_STATUSES, { error: INVALID_OPTION }).optional(),
});

export const salesQuerySchema: z.ZodType<SalesQuery> = z.strictObject({
  cursor: z
    .string({ error: CURSOR_MSG })
    .max(MAX_CURSOR_INPUT, CURSOR_MSG)
    .optional(),
  limit: pageLimitSchema.optional(),
  date: calendarDaySchema.optional(),
});

const AGENDA_DAYS = `Pide entre 1 y ${AGENDA_DAYS_MAX} días.`;

export const appointmentsQuerySchema: z.ZodType<AppointmentsQuery> =
  z.strictObject({
    from: calendarDaySchema,
    days: z.preprocess(
      (value) => (typeof value === 'string' ? Number(value) : value),
      z
        .int({ error: AGENDA_DAYS })
        .min(1, AGENDA_DAYS)
        .max(AGENDA_DAYS_MAX, AGENDA_DAYS),
    ),
  });

export const customersQuerySchema: z.ZodType<CustomersQuery> = z.strictObject({
  cursor: sortKeyCursorSchema,
  limit: pageLimitSchema.optional(),
  q: searchSchema,
  filter: z.enum(CUSTOMER_FILTERS, { error: INVALID_OPTION }).optional(),
});

export const setStorePriceRequestSchema: z.ZodType<SetStorePriceRequest> =
  z.strictObject({ price: priceSchema });

export const catalogLookupQuerySchema: z.ZodType<CatalogLookupQuery> =
  z.strictObject({
    code: z
      .string({ error: TEXT })
      .min(1, REQUIRED)
      .max(MAX_BARCODE_INPUT, TOO_LONG),
  });
