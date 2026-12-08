import { expect, sesion, sinDesbordes, test, type Rol } from './ayuda'
import { conversacionSeed } from './datos'

/**
 * Barrido de pantallas: abre CADA pantalla de cada rol, en celular (375 px) y en
 * computador (1280 px), y revisa que:
 *  - termine de cargar (sin esqueletos de carga) y tenga su título,
 *  - no se mueva de lado ni nada se salga de su tarjeta,
 *  - la consola quede sin errores,
 *  - y guarda una captura en e2e/capturas/ para revisarla a ojo.
 *
 * {chat} y {contacto} se cambian por una conversación de ejemplo que ese rol puede ver.
 */
const TAMANOS = {
  celular: { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true },
  computador: { viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false },
} as const

const PANTALLAS: Partial<Record<Rol, string[]>> = {
  dueno: [
    '/', '/conversaciones/{chat}', '/contactos', '/contactos/{contacto}', '/oportunidades', '/respuestas-rapidas',
    '/campanas', '/canales', '/reportes', '/primeros-pasos', '/asistente', '/atencion', '/conexiones', '/equipo', '/configuracion',
  ],
  agente: ['/', '/conversaciones/{chat}', '/contactos', '/contactos/{contacto}', '/oportunidades', '/reportes', '/configuracion'],
  otro: ['/', '/canales', '/campanas', '/atencion', '/conexiones', '/equipo'],
}

/** Conversación de ejemplo n.º 2: Instagram, del agente 1, sin mensajes por leer (abrirla no cambia nada). */
const SEED = 2

const nombreArchivo = (ruta: string) =>
  ruta === '/' ? 'bandeja' : ruta.slice(1).replace(/\/\{(chat|contacto)\}/, '-detalle').replace(/\//g, '-')

for (const [tamano, opciones] of Object.entries(TAMANOS)) {
  for (const [rol, rutas] of Object.entries(PANTALLAS)) {
    test.describe(`${rol} en ${tamano}`, () => {
      test.use({ ...opciones, storageState: sesion(rol as Rol) })
      for (const ruta of rutas) {
        test(ruta, async ({ page }) => {
          const ejemplo = await conversacionSeed(SEED)
          const esChat = ruta.includes('{chat}')
          await page.goto(ruta.replace('{chat}', String(ejemplo.id)).replace('{contacto}', String(ejemplo.contacto_id)))

          // En celular el chat ocupa toda la pantalla: su título es el nombre del contacto
          const titulo = esChat && tamano === 'celular' ? page.getByRole('heading', { name: ejemplo.contacto.nombre }) : page.locator('main h1').first()
          await expect(titulo).toBeVisible()
          await expect(page.locator('main .animate-pulse'), 'Debe terminar de cargar').toHaveCount(0)
          await expect(page.getByText('No tienes acceso a esta sección')).toHaveCount(0)
          if (esChat) await expect(page.locator('[data-direccion]').first()).toBeVisible()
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
