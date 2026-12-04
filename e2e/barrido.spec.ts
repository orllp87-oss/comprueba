import { expect, sesion, sinDesbordes, test, type Rol } from './ayuda'

/**
 * Barrido de pantallas: abre CADA pantalla de cada rol, en celular (375 px) y en
 * computador (1280 px), y revisa que:
 *  - termine de cargar (sin esqueletos de carga) y tenga su título,
 *  - no se mueva de lado ni nada se salga de su tarjeta,
 *  - la consola quede sin errores,
 *  - y guarda una captura en e2e/capturas/ para revisarla a ojo.
 *
 * Cada app agrega aquí sus pantallas (y quita las que ya no usa).
 */
const TAMANOS = {
  celular: { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true },
  computador: { viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false },
} as const

const PANTALLAS: Record<Rol, string[]> = {
  dueno: ['/', '/asistente', '/equipo', '/configuracion'],
  admin: ['/', '/asistente', '/equipo', '/configuracion'],
  miembro: ['/', '/asistente', '/equipo', '/configuracion'],
  otro: ['/', '/equipo', '/configuracion'],
}

const nombreArchivo = (ruta: string) => (ruta === '/' ? 'panel' : ruta.slice(1).replace(/\//g, '-'))

for (const [tamano, opciones] of Object.entries(TAMANOS)) {
  for (const [rol, rutas] of Object.entries(PANTALLAS)) {
    test.describe(`${rol} en ${tamano}`, () => {
      test.use({ ...opciones, storageState: sesion(rol as Rol) })
      for (const ruta of rutas) {
        test(ruta, async ({ page }) => {
          await page.goto(ruta)
          await expect(page.locator('main h1').first()).toBeVisible()
          await expect(page.locator('main .animate-pulse'), 'Debe terminar de cargar').toHaveCount(0)
          await expect(page.getByText('No tienes acceso a esta sección')).toHaveCount(0)
          await sinDesbordes(page)
          await page.screenshot({ path: `e2e/capturas/${rol}-${tamano}-${nombreArchivo(ruta)}.png`, fullPage: true })
        })
      }
    })
  }

  test.describe(`acceso en ${tamano}`, () => {
    test.use(opciones)
    for (const ruta of ['/login', '/registro']) {
      test(ruta, async ({ page }) => {
        await page.goto(ruta)
        await expect(page.getByPlaceholder('Correo electrónico').first()).toBeVisible()
        await sinDesbordes(page)
        await page.screenshot({ path: `e2e/capturas/acceso-${tamano}-${ruta.slice(1)}.png`, fullPage: true })
      })
    }
  })
}
