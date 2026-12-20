/*
 * Esquemas de los formularios web. Reutilizan las constantes y validaciones
 * compartidas de `@app/utils` (ya configurado con `jitless: true` para la CSP)
 * y solo agregan confirmaciones y controles propios de la interfaz.
 */
import {
  CATEGORY_NAME_MAX,
  ITEM_NAME_MAX,
  MAX_PRICE,
  PRODUCT_UNITS,
  ROLES,
  SERVICE_BUFFER_MAX,
  SERVICE_DURATION_MAX,
} from '@app/types';
import {
  MAX_ADDRESS,
  MAX_BUSINESS_NAME,
  MAX_EMAIL_LENGTH,
  MAX_PASSWORD_INPUT,
  MAX_PERSON_NAME,
  MAX_REASON,
  MAX_STORE_NAME,
  cleanLine,
  cleanedLineSchema,
  cleanedTextSchema,
  MAX_MIN_STOCK,
  newPasswordSchema,
  optionalRutFormSchema,
  parseQuantity,
  pinStrictSchema,
  skuSchema,
  visibleNameSchema,
} from '@app/utils';
import { z } from 'zod';

const email = z
  .string()
  .trim()
  .pipe(
    z
      .email('Escribe un correo válido')
      .max(MAX_EMAIL_LENGTH, 'Escribe un correo válido'),
  );

/** Texto de una línea, limpio como en la api. */
const line = (required: string, max: number) =>
  cleanedLineSchema(max, {
    required,
    tooLong: `Usa como máximo ${max} caracteres`,
  });

/** Una clave que ya existe: solo se exige que venga. */
const currentPassword = (message: string) =>
  z.string().min(1, message).max(MAX_PASSWORD_INPUT, 'Es demasiado larga');

const matches =
  <Field extends string>(field: Field, message: string) =>
  (
    values: Record<Field, string> & { confirmation: string },
    context: z.RefinementCtx,
  ) => {
    if (values[field] !== values.confirmation) {
      context.addIssue({ code: 'custom', path: ['confirmation'], message });
    }
  };
const PASSWORDS_DIFFER = 'Las claves no coinciden';

export const loginSchema = z.object({
  email,
  password: currentPassword('Escribe tu clave'),
});

export const resetRequestSchema = z.object({ email });

interface NewAccountForm {
  name: string;
  password: string;
  confirmation: string;
}

/** El mismo formulario sirve para las dos cuentas; cambian las reglas. */
function accountSchema({
  nameRequired,
  isNewPassword,
}: {
  nameRequired: boolean;
  isNewPassword: boolean;
}) {
  const schema = z.object({
    name: nameRequired
      ? line('Escribe tu nombre', MAX_PERSON_NAME)
      : z.string(),
    password: isNewPassword
      ? newPasswordSchema
      : currentPassword('Escribe la clave de tu cuenta'),
    confirmation: z.string(),
  });
  return isNewPassword
    ? schema.superRefine(
        matches('password', PASSWORDS_DIFFER) as (
          values: NewAccountForm,
          context: z.RefinementCtx,
        ) => void,
      )
    : schema;
}

export const acceptInvitationSchema = ({
  accountExists,
}: {
  accountExists: boolean;
}) =>
  accountSchema({
    nameRequired: !accountExists,
    isNewPassword: !accountExists,
  });

export const resetPasswordSchema = ({
  nameRequired,
}: {
  nameRequired: boolean;
}) => accountSchema({ nameRequired, isNewPassword: true });

export const changePasswordSchema = z
  .object({
    currentPassword: currentPassword('Escribe tu clave actual'),
    newPassword: newPasswordSchema,
    confirmation: z.string(),
  })
  .superRefine(matches('newPassword', PASSWORDS_DIFFER));

export const pinFormSchema = z
  .object({
    pin: pinStrictSchema,
    confirmation: z.string(),
    currentPassword: currentPassword('Escribe tu clave'),
  })
  .superRefine(matches('pin', 'Los PIN no coinciden'));

export const businessSchema = z.object({
  name: line('Escribe el nombre del negocio', MAX_BUSINESS_NAME),
  rut: optionalRutFormSchema,
});

export const newBusinessSchema = businessSchema.extend({ ownerEmail: email });

export const ownerInviteSchema = z.object({ email });

const reasonText = cleanedTextSchema(
  MAX_REASON,
  `Usa como máximo ${MAX_REASON} caracteres`,
);

export const suspendSchema = z.object({
  reason: reasonText.pipe(z.string().min(1, 'Escribe el motivo')),
});

export const reactivateSchema = z.object({ reason: reasonText });

export const storeSchema = z.object({
  name: line('Escribe el nombre del local', MAX_STORE_NAME),
  address: z
    .string()
    .transform((value) => cleanLine(value))
    .pipe(
      z.string().max(MAX_ADDRESS, `Usa como máximo ${MAX_ADDRESS} caracteres`),
    ),
  timezone: z.string().min(1, 'Elige la zona horaria'),
});

const access = {
  roles: z.array(z.enum(ROLES)).min(1, 'Elige al menos un rol'),
  /** Todos los locales, también los que se creen después. */
  allStores: z.boolean(),
  storeIds: z.array(z.string()),
};

function requireStores(
  values: { allStores: boolean; storeIds: string[] },
  context: z.RefinementCtx,
) {
  if (!values.allStores && values.storeIds.length === 0) {
    context.addIssue({
      code: 'custom',
      path: ['storeIds'],
      message: 'Elige al menos un local',
    });
  }
}

export const memberAccessSchema = z.object(access).superRefine(requireStores);

export const inviteSchema = z
  .object({ email, ...access })
  .superRefine(requireStores);

// --- Catálogo ---

/** Los montos van sin decimales; se aceptan los puntos de miles y el `$`. */
const AMOUNT_NOISE = /[.\s]|^\$/g;
const AMOUNT_PROBLEMS = {
  format: 'Escribe un monto entero en pesos, sin decimales.',
  max: 'Es demasiado alto.',
};

function readAmount(
  value: string,
): { amount: number | null } | { problem: keyof typeof AMOUNT_PROBLEMS } {
  const digits = value.trim().replace(AMOUNT_NOISE, '');
  if (digits === '') return { amount: null };
  if (!/^\d+$/.test(digits)) return { problem: 'format' };
  if (Number(digits) > MAX_PRICE) return { problem: 'max' };
  return { amount: Number(digits) };
}

/** El monto en pesos de lo digitado; `null` si está vacío o no es válido. */
export function parseAmount(value: string): number | null {
  const read = readAmount(value);
  return 'amount' in read ? read.amount : null;
}

/** Monto digitado en pesos; vacío es `null`. */
const optionalAmount = z.string().transform((value, context): number | null => {
  const read = readAmount(value);
  if ('problem' in read) {
    context.addIssue({
      code: 'custom',
      message: AMOUNT_PROBLEMS[read.problem],
    });
    return z.NEVER;
  }
  return read.amount;
});

/** Minutos enteros digitados; vacío es `null`. */
const optionalMinutes = (max: number) =>
  z.string().transform((value, context): number | null => {
    const digits = value.trim();
    if (digits === '') return null;
    if (!/^\d+$/.test(digits)) {
      context.addIssue({
        code: 'custom',
        message: 'Escribe los minutos como un número entero.',
      });
      return z.NEVER;
    }
    if (Number(digits) > max) {
      context.addIssue({ code: 'custom', message: 'Es demasiado largo.' });
      return z.NEVER;
    }
    return Number(digits);
  });

const requiredAmount = (required: string) =>
  optionalAmount.pipe(z.number({ error: required }));

const taxRateField = z.enum(['19', '0'], { error: 'Elige el IVA.' });
const nameField = visibleNameSchema(ITEM_NAME_MAX);

export const categoryFormSchema = z.object({
  name: visibleNameSchema(CATEGORY_NAME_MAX),
});

export const productFormSchema = z
  .object({
    name: nameField,
    categoryId: z.string(),
    price: requiredAmount('Escribe el precio con IVA.'),
    taxRate: taxRateField,
    sku: skuSchema,
    unit: z.enum(PRODUCT_UNITS, { error: 'Elige la unidad de venta.' }),
    /** En la unidad de venta, con coma; se pasa a unidad base al enviar. */
    minStock: z.string(),
    /** Solo si la persona puede verlo. */
    cost: optionalAmount,
    tracksExpiry: z.boolean(),
    barcodes: z.array(z.string()),
  })
  .superRefine(({ minStock, unit }, context) => {
    const quantity = minStock.trim() === '' ? 0 : parseQuantity(minStock, unit);
    if (quantity === null || quantity > MAX_MIN_STOCK) {
      context.addIssue({
        code: 'custom',
        path: ['minStock'],
        message:
          unit === 'unit'
            ? 'Escribe un número entero.'
            : 'Escribe un número con hasta 3 decimales, con coma.',
      });
    }
  });

export const serviceFormSchema = z.object({
  name: nameField,
  categoryId: z.string(),
  /** Vacío: a cotizar. */
  price: optionalAmount,
  taxRate: taxRateField,
  durationMinutes: optionalMinutes(SERVICE_DURATION_MAX).pipe(
    z
      .number({ error: 'Escribe cuánto dura.' })
      .min(1, 'Debe durar al menos un minuto.'),
  ),
  bufferBeforeMinutes: optionalMinutes(SERVICE_BUFFER_MAX).transform(
    (minutes) => minutes ?? 0,
  ),
  bufferAfterMinutes: optionalMinutes(SERVICE_BUFFER_MAX).transform(
    (minutes) => minutes ?? 0,
  ),
  requiresDeposit: z.boolean(),
});

/** Fijar el precio de un local: obligatorio, a diferencia del del servicio. */
export const storePriceFormSchema = z.object({
  price: requiredAmount('Escribe el precio con IVA.'),
});
