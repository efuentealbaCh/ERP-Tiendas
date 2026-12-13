/** Validación de cuerpos y consultas con los esquemas Zod compartidos. */
import type { ValidationFailedDetails } from '@app/types';
import type { z } from 'zod';
import { apiError, apiTry } from './api-error';

type Field = ValidationFailedDetails['fields'][number];

/** El nombre del campo lo elige el cliente: se acorta antes de repetirlo. */
const MAX_PATH = 60;

function invalid(fields: Field[]) {
  return apiError(400, 'VALIDATION_FAILED', 'Revisa los datos enviados.', {
    fields,
  } satisfies ValidationFailedDetails);
}

/** Convierte incidencias de Zod en un problema por campo sin repetir valores. */
function toFields(issues: readonly z.core.$ZodIssue[]): Field[] {
  const seen = new Set<string>();
  const fields: Field[] = [];
  const push = (path: string, message: string) => {
    const trimmed = path.slice(0, MAX_PATH);
    if (seen.has(trimmed)) return;
    seen.add(trimmed);
    fields.push({ path: trimmed, message });
  };

  for (const issue of issues) {
    if (issue.code === 'unrecognized_keys') {
      const prefix = issue.path.map(String).join('.');
      for (const key of issue.keys) {
        const path = prefix ? `${prefix}.${key}` : key;
        push(path, 'Este campo no se admite.');
      }
      continue;
    }
    const path = issue.path.map(String).join('.');
    push(path, issue.message || 'El valor no es válido.');
  }

  return fields;
}

/**
 * Valida y limpia el cuerpo o consulta con un esquema Zod. Rechaza campos no
 * declarados (esquemas `z.strictObject`).
 *
 * @throws {ApiError} 400 `VALIDATION_FAILED`.
 */
export function parseBody<T>(schema: z.ZodType<T>, body: unknown): T {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw invalid([{ path: '', message: 'Envía un objeto JSON.' }]);
  }
  const result = schema.safeParse(body);
  if (!result.success) {
    throw invalid(toFields(result.error.issues));
  }
  return result.data;
}

/** `parseBody` para un controlador con Effect: el rechazo es un error tipado. */
export const parseBodyEffect = <T>(schema: z.ZodType<T>, body: unknown) =>
  apiTry(() => parseBody(schema, body));
