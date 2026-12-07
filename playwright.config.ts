import { defineConfig } from '@playwright/test'

/**
 * Pruebas en el navegador con Playwright (npm run test:e2e).
 *
 * Abren la app en un navegador de verdad y la recorren como cada rol del seed
 * (Dueño, dos Agentes y el Dueño de "Otro negocio"), en celular y computador.
 *
 * Antes de correrlas: `npx supabase start`, `npx supabase db reset` y, en otra terminal,
 * `npx supabase functions serve --env-file pruebas/funciones.env`.
 * Ver README -> "Pruebas en el navegador".
 *
 * Cada app agrega sus propias pruebas en e2e/ y sus pantallas en e2e/barrido.spec.ts.
 */
export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/preparar.ts',
  // Comparten los datos de ejemplo: van una tras otra
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  use: {
    baseURL: 'http://localhost:5173',
    locale: 'es-EC',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    // Inicia sesión una vez por rol y guarda la sesión (e2e/.sesiones, no se sube)
    { name: 'sesiones', testMatch: /sesiones\.setup\.ts/ },
    {
      name: 'app',
      testMatch: /.*\.spec\.ts/,
      dependencies: ['sesiones'],
      use: { viewport: { width: 1280, height: 800 } },
    },
  ],
  // Usa la app que ya está corriendo con `npm run dev`; si no, la levanta
  webServer: {
    command: 'npm run dev -- --port 5173 --strictPort',
    url: 'http://localhost:5173',
    reuseExistingServer: true,
    timeout: 60_000,
  },
})
