/**
 * Pruebas unitarias: sin Docker. El paquete es CommonJS; para cargar `effect`
 * (ESM) Jest necesita `--experimental-vm-modules` (ver el script `test`).
 */
module.exports = {
  testEnvironment: 'node',
  roots: ['<rootDir>/src', '<rootDir>/test'],
  testMatch: ['**/*.spec.ts'],
  transform: {
    '^.+\\.ts$': ['ts-jest', { tsconfig: 'tsconfig.json' }],
  },
};
