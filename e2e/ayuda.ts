import { test as base, expect, type Page } from '@playwright/test'
import { config } from '../src/config'

/**
 * Ayudas para las pruebas en el navegador.
 * Usuarios del seed local (supabase/seed.sql), todos con la misma contraseña de prueba.
 */
export const CLAVE_DEMO = 'Demo-1234'
export const USUARIOS = {
  dueno: 'dueno@ejemplo.test',
  agente: 'agente1@ejemplo.test',
  agente2: 'agente2@ejemplo.test',
  otro: 'otro@ejemplo.test', // Dueño de "Otro negocio"
} as const
export type Rol = keyof typeof USUARIOS

/** Sesión guardada de un rol (la crea e2e/sesiones.setup.ts). */
export const sesion = (rol: Rol) => `e2e/.sesiones/${rol}.json`

/**
 * `test` con una revisión automática: al terminar cada prueba, la consola del
 * navegador no debe tener errores rojos. Si una prueba provoca un error a
 * propósito, lo declara con `consola.permitir(/patrón/)`.
 */
type Consola = { errores: string[]; permitir: (patron: RegExp) => void }
export const test = base.extend<{ consola: Consola }>({
  consola: [
    async ({ page }, usar) => {
      const errores: string[] = []
      const permitidos: RegExp[] = []
      page.on('console', (mensaje) => {
        if (mensaje.type() === 'error') errores.push(mensaje.text())
      })
      page.on('pageerror', (error) => errores.push(error.message))
      await usar({ errores, permitir: (patron) => permitidos.push(patron) })
      const inesperados = errores.filter((e) => !permitidos.some((p) => p.test(e)))
      expect(inesperados, 'La consola del navegador no debe tener errores').toEqual([])
    },
    { auto: true },
  ],
})
export { expect }

/** Inicia sesión desde la pantalla de acceso. */
export async function entrar(page: Page, email: string) {
  await page.goto('/login')
  await page.getByPlaceholder('Correo electrónico').first().fill(email)
  const clave = page.getByPlaceholder('Contraseña', { exact: true })
  await clave.fill(CLAVE_DEMO)
  await clave.press('Enter')
  await expect(page.getByRole('navigation').getByRole('link', { name: config.textos.menu.bandeja, exact: true })).toBeVisible()
}

/**
 * La pantalla no se mueve de lado y nada se sale del borde de su tarjeta
 * (salvo dentro de algo que se desliza, como una tabla ancha).
 */
export async function sinDesbordes(page: Page) {
  const ancho = await page.evaluate(() => document.documentElement.scrollWidth)
  expect(ancho, 'La página no debe tener scroll horizontal').toBeLessThanOrEqual(page.viewportSize()?.width ?? 375)

  const fuera = await page.evaluate(() => {
    const encontrados: string[] = []
    for (const tarjeta of Array.from(document.querySelectorAll('main section'))) {
      const borde = tarjeta.getBoundingClientRect().right + 1
      for (const el of Array.from(tarjeta.querySelectorAll('*'))) {
        const caja = el.getBoundingClientRect()
        if (caja.width === 0 || caja.right <= borde) continue
        let padre = el.parentElement
        let desliza = false
        while (padre && padre !== tarjeta) {
          const overflow = getComputedStyle(padre).overflowX
          if (overflow === 'auto' || overflow === 'scroll' || overflow === 'hidden') {
            desliza = true
            break
          }
          padre = padre.parentElement
        }
        if (!desliza) encontrados.push(`<${el.tagName.toLowerCase()}> "${(el.textContent ?? '').trim().slice(0, 40)}"`)
      }
    }
    return encontrados.slice(0, 5)
  })
  expect(fuera, 'Nada debe salirse de su tarjeta').toEqual([])
}
