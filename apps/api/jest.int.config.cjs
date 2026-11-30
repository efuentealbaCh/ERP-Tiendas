/** Pruebas de integración con Testcontainers: Docker debe estar en marcha. */
// eslint-disable-next-line @typescript-eslint/no-require-imports -- es CommonJS
const unit = require('./jest.config.cjs');

module.exports = {
  ...unit,
  testMatch: ['**/*.int-spec.ts'],
  setupFiles: ['<rootDir>/test/support/force-ipv4.ts'],
  // La primera ejecución puede tener que descargar las imágenes.
  testTimeout: 120_000,
};
