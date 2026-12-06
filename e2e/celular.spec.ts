import { config } from '../src/config'
import { expect, sesion, sinDesbordes, test } from './ayuda'
import { limpiarSimuladas, simularMensaje } from './datos'

/**
 * Bandeja y chat en celular (375 px): la lista y el chat son pantallas separadas (PRD 0 y 12.7).
 */
const chat = config.textos.chat

test.use({ storageState: sesion('dueno'), viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true })
test.afterAll(() => limpiarSimuladas())

test('en celular: de la lista al chat, responder, ver los detalles y volver', async ({ page }) => {
  const mensaje = `Desde el celular ${Date.now()}`
  await simularMensaje(mensaje)

  // 1) La bandeja muestra solo la lista
  await page.goto('/')
  const lista = page.getByRole('list', { name: 'Conversaciones' })
  await expect(lista.getByRole('link', { name: new RegExp(mensaje) })).toBeVisible()
  await expect(page.getByLabel(chat.escribir)).toHaveCount(0)
  await sinDesbordes(page)

  // 2) Al tocar una conversación, el chat ocupa la pantalla y la lista se esconde
  await lista.getByRole('link', { name: new RegExp(mensaje) }).tap()
  await expect(page.getByLabel(chat.escribir)).toBeVisible()
  await expect(lista).toBeHidden()
  await expect(page.locator('main h1')).toBeHidden()
  await sinDesbordes(page)

  // La caja para escribir queda a la vista sin tener que desplazarse
  const caja = await page.getByLabel(chat.escribir).boundingBox()
  expect(caja!.y + caja!.height).toBeLessThanOrEqual(812)

  // 3) Responder
  await page.getByLabel(chat.escribir).fill('Respuesta desde el celular')
  await page.getByRole('button', { name: chat.enviar, exact: true }).tap()
  const burbuja = page.locator('[data-direccion="saliente"]').filter({ hasText: 'Respuesta desde el celular' })
  await expect(burbuja).toBeVisible()
  await expect(burbuja).toHaveAttribute('data-estado', /enviado|entregado|leido/)
  await sinDesbordes(page)

  // 4) Detalles en una ventana que sube desde abajo
  await page.getByRole('button', { name: chat.detalles }).tap()
  const detalles = page.getByRole('dialog', { name: config.textos.panelContacto.titulo })
  await expect(detalles.getByRole('button', { name: config.textos.panelContacto.crearOportunidad })).toBeVisible()
  await page.screenshot({ path: 'e2e/capturas/dueno-celular-chat-detalles.png' })
  await detalles.getByRole('button', { name: 'Cerrar', exact: true }).tap()

  // 5) Volver a la lista
  await page.getByRole('link', { name: config.textos.bandeja.volver }).tap()
  await expect(page).toHaveURL(/\/$/)
  await expect(lista).toBeVisible()
})
