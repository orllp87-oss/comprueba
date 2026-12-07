import type { Page } from '@playwright/test'
import { config } from '../src/config'
import { expect, sinDesbordes, test } from '../e2e/ayuda'

/**
 * Pruebas de humo: lo mínimo que debe funcionar en la app publicada.
 * No inician sesión ni guardan nada. `test` (de e2e/ayuda) revisa además
 * que la consola del navegador no tenga errores.
 */

// Dirección de Supabase: la misma del .env que usa la app
try {
  process.loadEnvFile('.env')
} catch {
  // Sin .env se saltan las pruebas de las funciones del servidor
}
const SUPABASE = process.env.VITE_SUPABASE_URL
const LLAVE = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_ANON_KEY || ''

/** El botón que envía el registro (el panel morado tiene otro "Crear cuenta" que solo desliza). */
const botonCrear = (page: Page) => page.locator('button[type="submit"]', { hasText: config.textos.registro.boton })

test('la portada lleva al login y muestra el formulario', async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveURL(/\/login$/)
  await expect(page.getByRole('heading', { name: config.textos.login.titulo })).toBeVisible()
  await expect(page.getByPlaceholder('Correo electrónico').first()).toBeVisible()
  await expect(page.getByPlaceholder('Contraseña', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: config.textos.login.boton, exact: true })).toBeVisible()
  await sinDesbordes(page)
})

test('el registro carga con sus cuatro campos', async ({ page }) => {
  await page.goto('/registro')
  await expect(page.getByRole('heading', { name: config.textos.registro.titulo })).toBeVisible()
  await expect(page.getByPlaceholder('Tu nombre')).toBeVisible()
  await expect(page.getByPlaceholder(config.textos.registro.campoNegocio)).toBeVisible()
  await expect(page.getByPlaceholder('Contraseña (mínimo 8 caracteres)')).toBeVisible()
  await expect(botonCrear(page)).toBeVisible()
  await sinDesbordes(page)
})

test('el registro no se envía con los campos vacíos', async ({ page }) => {
  await page.goto('/registro')
  await botonCrear(page).click()
  // El navegador frena el envío: seguimos en el registro y el primer campo queda marcado
  await expect(page).toHaveURL(/\/registro$/)
  const valido = await page.getByPlaceholder('Tu nombre').evaluate((campo: HTMLInputElement) => campo.validity.valid)
  expect(valido).toBe(false)
})

// Recargar o abrir un enlace directo a una pantalla privada no debe dar "página no encontrada":
// la app carga y, sin sesión, manda al login.
for (const ruta of ['/bandeja', '/contactos', '/oportunidades', '/canales', '/asistente', '/equipo', '/configuracion']) {
  test(`${ruta} pide iniciar sesión`, async ({ page }) => {
    const respuesta = await page.goto(ruta)
    expect(respuesta?.status()).toBe(200)
    await expect(page).toHaveURL(/\/login$/)
    await expect(page.getByRole('heading', { name: config.textos.login.titulo })).toBeVisible()
  })
}

test('el logo y la página se sirven bien', async ({ request }) => {
  const logo = await request.get('/logo.svg')
  expect(logo.status()).toBe(200)
  expect(logo.headers()['content-type']).toContain('image/svg')
  const portada = await request.get('/')
  expect(portada.status()).toBe(200)
  expect(await portada.text()).toContain('<div id="root">')
})

test.describe('servidor (Supabase)', () => {
  test.skip(!SUPABASE, 'Falta VITE_SUPABASE_URL en .env')

  test('Supabase responde y permite registrarse por correo', async ({ request }) => {
    const respuesta = await request.get(`${SUPABASE}/auth/v1/settings`, { headers: { apikey: LLAVE } })
    expect(respuesta.status()).toBe(200)
    const ajustes = await respuesta.json()
    expect(ajustes.external.email).toBe(true)
    expect(ajustes.disable_signup).toBe(false)
  })

  test('las tablas no se pueden leer sin sesión', async ({ request }) => {
    for (const tabla of ['negocios', 'contactos', 'conversaciones', 'mensajes']) {
      const respuesta = await request.get(`${SUPABASE}/rest/v1/${tabla}?select=id&limit=1`, { headers: { apikey: LLAVE } })
      // 401 (sin permiso) o una lista vacía: nunca datos
      const datos = respuesta.ok() ? await respuesta.json() : []
      expect(datos, `La tabla ${tabla} no debe devolver filas sin sesión`).toEqual([])
    }
  })

  test('las funciones del servidor rechazan a quien no tiene sesión', async ({ request }) => {
    for (const funcion of ['ia-conversacion', 'ia-responder', 'invitar-miembro', 'zernio-enviar', 'zernio-canales', 'zernio-campanas', 'zernio-adjunto']) {
      const respuesta = await request.post(`${SUPABASE}/functions/v1/${funcion}`, { data: {} })
      expect(respuesta.status(), `${funcion} debe exigir sesión`).toBe(401)
    }
  })

  test('el webhook y el respaldo rechazan llamadas sin su secreto', async ({ request }) => {
    for (const funcion of ['zernio-webhook', 'zernio-respaldo']) {
      const respuesta = await request.post(`${SUPABASE}/functions/v1/${funcion}`, { data: {} })
      expect(respuesta.status(), `${funcion} debe responder 401 sin firma o secreto`).toBe(401)
    }
  })
})
