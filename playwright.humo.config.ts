import { defineConfig } from '@playwright/test'

/**
 * Pruebas de humo (npm run test:humo).
 *
 * Revisan la app YA PUBLICADA, sin Docker ni Supabase local:
 * que carguen el login y el registro, que las pantallas privadas pidan sesión
 * y que las funciones del servidor rechacen a quien no tiene permiso.
 *
 * No inician sesión y no escriben datos, así que se pueden correr contra producción.
 * Las pruebas completas (bandeja, permisos, envíos, IA) siguen en e2e/ (npm run test:e2e).
 *
 * Para probar otra dirección:  URL_HUMO=https://tu-app.ejemplo.com npm run test:humo
 */
export default defineConfig({
  testDir: './humo',
  fullyParallel: true,
  // Un corte de red puntual no debe marcar la prueba como fallida
  retries: 1,
  timeout: 30_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  use: {
    baseURL: process.env.URL_HUMO || 'https://comprueba.trattovia.workers.dev',
    locale: 'es-EC',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'computador', use: { viewport: { width: 1280, height: 800 } } },
    { name: 'celular', use: { viewport: { width: 375, height: 812 } } },
  ],
})
