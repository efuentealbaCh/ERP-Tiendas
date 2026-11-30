/*
 * Esquemas de los formularios. Reflejan los DTO de la api (mismos largos y la
 * misma limpieza de texto); la api vuelve a validar todo. Lo que solo ella sabe
 * (claves comunes o iguales al correo, nombres repetidos) llega como error.
 */
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, ROLES } from '@app/types';
import { checkPin, cleanLine, cleanText, normalizeRut } from '@app/utils';
import { z } from 'zod';

// Zod compila con `new Function`, que la CSP bloquea y reporta: se desactiva.
z.config({ jitless: true });

const MAX_EMAIL = 254;
const MAX_PERSON_NAME = 100;
const MAX_BUSINESS_NAME = 100;
const MAX_STORE_NAME = 80;
const MAX_ADDRESS = 200;
const MAX_REASON = 500;
/** Tope de la api para una clave que solo se compara. */
const MAX_PASSWORD_INPUT = 1_024;

const email = z
  .string()
  .trim()
  .pipe(
    z
      .email('Escribe un correo válido')
      .max(MAX_EMAIL, 'Escribe un correo válido'),
  );

/** Texto de una línea, limpio como en la api. */
const line = (required: string, max: number) =>
  z
    .string()
    .transform((value) => cleanLine(value))
    .pipe(
      z.string().min(1, required).max(max, `Usa como máximo ${max} caracteres`),
    );

/** Una clave que ya existe: solo se exige que venga. */
const currentPassword = (message: string) =>
  z.string().min(1, message).max(MAX_PASSWORD_INPUT, 'Es demasiado larga');

/** Largo como lo mide la api: puntos de código tras normalizar a NFKC. */
function newPasswordProblem(password: string): string | null {
  const length = [...password.normalize('NFKC')].length;
  if (length < PASSWORD_MIN_LENGTH) {
    return `Usa al menos ${PASSWORD_MIN_LENGTH} caracteres`;
  }
  return length > PASSWORD_MAX_LENGTH
    ? `Usa como máximo ${PASSWORD_MAX_LENGTH} caracteres`
    : null;
}

const newPassword = z.string().superRefine((value, context) => {
  const message = newPasswordProblem(value);
  if (message) context.addIssue({ code: 'custom', message });
});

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
      ? newPassword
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
    newPassword,
    confirmation: z.string(),
  })
  .superRefine(matches('newPassword', PASSWORDS_DIFFER));

const PIN_PROBLEMS = {
  format: 'El PIN tiene de 4 a 6 dígitos',
  trivial: 'No uses dígitos repetidos (1111) ni seguidos (1234)',
};

export const pinFormSchema = z
  .object({
    pin: z.string().superRefine((value, context) => {
      const reason = checkPin(value);
      if (reason) {
        context.addIssue({ code: 'custom', message: PIN_PROBLEMS[reason] });
      }
    }),
    confirmation: z.string(),
    currentPassword: currentPassword('Escribe tu clave'),
  })
  .superRefine(matches('pin', 'Los PIN no coinciden'));

/** Vacío significa «sin RUT». */
const optionalRut = z
  .string()
  .trim()
  .refine((value) => value === '' || normalizeRut(value) !== null, {
    message: 'El RUT no es válido',
  });

export const businessSchema = z.object({
  name: line('Escribe el nombre del negocio', MAX_BUSINESS_NAME),
  rut: optionalRut,
});

export const newBusinessSchema = businessSchema.extend({ ownerEmail: email });

export const ownerInviteSchema = z.object({ email });

const reasonText = z
  .string()
  .transform((value) => cleanText(value))
  .pipe(z.string().max(MAX_REASON, `Usa como máximo ${MAX_REASON} caracteres`));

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
