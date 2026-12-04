import { defineConfig } from 'vitest/config'

// Pruebas automáticas (npm test). Ver README -> "Pruebas automáticas".
export default defineConfig({
  test: {
    include: ['pruebas/**/*.test.ts'],
    environment: 'node',
    // Enciende el "Zernio falso" y revisa que Supabase local esté listo
    globalSetup: ['pruebas/preparar.ts'],
    // Las pruebas comparten los datos de ejemplo: van una tras otra
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
})
