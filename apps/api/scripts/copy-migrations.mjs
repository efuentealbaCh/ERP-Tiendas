// tsc solo emite TypeScript: las migraciones .sql se copian junto al compilado.
// Se borra el destino para que una migración que ya no existe no quede en dist.
// El README va también: `pnpm deploy` descarta las carpetas vacías y, sin
// ninguna migración, el paso `migrate` no encontraría la suya.
import { copyFileSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const source = path.join(root, 'src/infra/database/migrations');
const target = path.join(root, 'dist/infra/database/migrations');

rmSync(target, { recursive: true, force: true });
mkdirSync(target, { recursive: true });
for (const name of readdirSync(source)) {
  if (name.endsWith('.sql') || name === 'README.md') {
    copyFileSync(path.join(source, name), path.join(target, name));
  }
}
