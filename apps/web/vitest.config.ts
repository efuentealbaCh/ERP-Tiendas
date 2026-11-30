import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vitest/config';

// Configuración aparte: las pruebas de `lib/` no necesitan los plugins de la app.
export default defineConfig({
  resolve: {
    alias: { '@': fileURLToPath(new URL('./app', import.meta.url)) },
  },
  test: { include: ['app/**/*.spec.ts'] },
});
