import type { FieldValues, Path, UseFormSetError } from 'react-hook-form';
import { toFormErrors } from './form-errors';

/**
 * Pone los errores de la api en sus campos y enfoca el primero.
 *
 * @returns El mensaje que no es de un campo, o `null`.
 */
export function applyFormErrors<Values extends FieldValues>(
  setError: UseFormSetError<Values>,
  error: unknown,
  fields: readonly Path<Values>[],
): string | null {
  const result = toFormErrors(error, fields);
  result.fields.forEach(({ name, message }, index) => {
    setError(name, { message }, { shouldFocus: index === 0 });
  });
  return result.general;
}
