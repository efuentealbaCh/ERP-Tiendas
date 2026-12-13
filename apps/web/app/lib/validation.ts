/*
 * Esquemas de los formularios web. Reutilizan las constantes y validaciones
 * compartidas de `@app/utils` (ya configurado con `jitless: true` para la CSP)
 * y solo agregan confirmaciones y controles propios de la interfaz.
 */
import { ROLES } from '@app/types';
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
  newPasswordSchema,
  optionalRutFormSchema,
  pinStrictSchema,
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
