/** Lleva los errores de la api al campo del formulario que corresponde. */
import type { ValidationFailedDetails } from '@app/types';
import { ApiError, type ClientErrorCode } from './api';

const GENERIC = 'Algo salió mal. Inténtalo de nuevo.';

/** Códigos que hablan de un campo, con los nombres que puede tener. */
const FIELD_BY_CODE: Partial<Record<ClientErrorCode, string[]>> = {
  CURRENT_PASSWORD_INVALID: ['currentPassword'],
  WEAK_PASSWORD: ['newPassword', 'password'],
  WEAK_PIN: ['pin'],
  INVALID_RUT: ['rut'],
  STORE_NAME_TAKEN: ['name'],
  CATEGORY_NAME_TAKEN: ['name'],
  PRODUCT_NAME_TAKEN: ['name'],
  SERVICE_NAME_TAKEN: ['name'],
  SKU_TAKEN: ['sku'],
  CATEGORY_INACTIVE: ['categoryId'],
  CATEGORY_NOT_FOUND: ['categoryId'],
  INVALID_TIMEZONE: ['timezone'],
  REASON_REQUIRED: ['reason'],
};

/** El mensaje que se puede mostrar. El de un error propio no se repite. */
export function errorMessage(error: unknown): string {
  return error instanceof ApiError ? error.message : GENERIC;
}

export interface FormErrors<Field extends string> {
  fields: { name: Field; message: string }[];
  /** Lo que no es de un campo; `null` si todo quedó en alguno. */
  general: string | null;
}

export function toFormErrors<Field extends string>(
  error: unknown,
  formFields: readonly Field[],
): FormErrors<Field> {
  const message = errorMessage(error);
  const general = { fields: [], general: message };
  if (!(error instanceof ApiError)) return general;
  const own = (name: string): name is Field =>
    (formFields as readonly string[]).includes(name);

  if (error.code === 'VALIDATION_FAILED') {
    const details = error.details as ValidationFailedDetails | undefined;
    const fields = (details?.fields ?? []).flatMap(({ path, message: text }) =>
      own(path) ? [{ name: path, message: text }] : [],
    );
    return fields.length > 0 ? { fields, general: null } : general;
  }
  const name = FIELD_BY_CODE[error.code]?.find(own);
  return name ? { fields: [{ name, message }], general: null } : general;
}
