import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { parseEnv } from 'node:util';

/** `.env` de la raíz del repositorio, visto desde `src/config` o `dist/config`. */
export const ROOT_ENV_FILE = path.resolve(
  import.meta.dirname,
  '../../../../.env',
);

/**
 * Copia desde un archivo `.env` **solo** las variables pedidas. A diferencia de
 * `node --env-file`, lo demás (la URL de `erp_owner`, las claves de los roles y
 * la del superusuario) nunca llega a `process.env`.
 *
 * Como en `--env-file`, lo que ya está en el entorno tiene prioridad. Si el
 * archivo no existe no hace nada: las variables pueden venir del entorno.
 *
 * @param file Ruta del archivo.
 * @param keys Nombres que se permite copiar.
 * @param target Entorno de destino, normalmente `process.env`.
 */
export function loadEnvFile(
  file: string,
  keys: readonly string[],
  target: Record<string, string | undefined>,
): void {
  if (!existsSync(file)) return;
  const values = parseEnv(readFileSync(file, 'utf8'));
  for (const key of keys) {
    const value = values[key];
    if (value !== undefined && target[key] === undefined) {
      target[key] = value;
    }
  }
}
