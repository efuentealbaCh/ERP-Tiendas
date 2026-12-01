/**
 * Pruebas de punta a punta contra el stack de producción local (`pnpm stack:up`
 * y `pnpm stack:init`): `pnpm test:web`.
 *
 * El destino es fijo y no se puede cambiar: las pruebas crean operadores y
 * negocios, así que nunca deben correr contra un despliegue real.
 */
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.e2e.ts',
  outputDir: './test-results',
  // Comparten los límites de solicitudes por IP del stack: de a una.
  workers: 1,
  // Sin reintentos: esconderían fallos y gastarían esos límites.
  retries: 0,
  forbidOnly: !!process.env.CI,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  reporter: 'list',
  use: {
    baseURL: 'https://localhost',
    // El certificado lo emite la autoridad local de Caddy.
    ignoreHTTPSErrors: true,
    locale: 'es-CL',
    // Las trazas guardan claves y enlaces de la prueba: quedan fuera de git.
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        // Docker Desktop en Windows puede colgarse por IPv6 (`::1`).
        launchOptions: {
          args: ['--host-resolver-rules=MAP localhost 127.0.0.1'],
        },
      },
    },
  ],
});
