/** Pruebas de integración con Testcontainers: requieren Docker en ejecución. */
// Jest carga esta configuración como CommonJS.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const base = require('./jest.config.cjs');

module.exports = {
  ...base,
  testRegex: '\\.int-spec\\.ts$',
  setupFiles: ['<rootDir>/src/testing/prefer-ipv4.ts'],
  // La primera ejecución puede tener que descargar la imagen de Valkey.
  testTimeout: 120000,
};
