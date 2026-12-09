import { config } from '../src/config'
import { expect, sesion, test } from './ayuda'
import { admin, como, limpiarSimuladas, simularMensaje } from './datos'

/**
 * La IA que responde sola (pantalla Asistente IA) y el menú plegable.
 * Que la IA genere y envíe la respuesta se prueba en pruebas/ia-responde.test.ts
 * (con una IA simulada); aquí se prueba lo que ve la persona en el navegador.
 */
const textos = config.textos.asistente
const chat = config.textos.chat

test.use({ storageState: sesion('dueno') })

/** Deja la IA apagada y sin instrucciones, como viene en los datos de ejemplo. */
async function apagarIA() {
  const dueno = await como('dueno')
  await admin().from('ajustes_ia').update({ activa: false, instrucciones: '', ultimo_error: null, ultimo_error_en: null }).eq('negocio_id', dueno.negocioId)
}

test.afterAll(async () => {
  await apagarIA()
  await limpiarSimuladas()
})

test('el Dueño enciende la IA; en el chat se ven sus mensajes y cualquiera puede detenerla', async ({ page }) => {
  await apagarIA()
  page.on('dialog', (dialogo) => dialogo.accept())

  // 1) Sin instrucciones no se puede encender
  await page.goto('/asistente')
  await page.getByRole('button', { name: textos.encender }).click()
  await expect(page.getByText(textos.sinInstrucciones)).toBeVisible()

  // 2) Guardar instrucciones y encender
  await page.getByLabel(textos.etiquetaInstrucciones).fill('Vendemos tortas. La de 10 personas cuesta $25.')
  await page.getByRole('button', { name: textos.guardar }).click()
  await expect(page.getByText(textos.guardado)).toBeVisible()
  await page.getByRole('button', { name: textos.encender }).click()
  await expect(page.getByText(textos.encendida)).toBeVisible()

  // 3) Llega un mensaje y la IA lo responde (aquí la respuesta se guarda directo, como lo hace el servidor)
  const id = await simularMensaje(`Prueba IA ${Date.now()}`)
  const dueno = await como('dueno')
  await admin().from('mensajes').insert({
    negocio_id: dueno.negocioId, conversacion_id: id, direccion: 'saliente', texto: 'Hola, la torta de 10 personas cuesta $25.', estado: 'enviado', es_ia: true,
  })

  await page.goto(`/conversaciones/${id}`)
  const respuesta = page.locator('[data-direccion="saliente"]').filter({ hasText: 'cuesta $25' })
  await expect(respuesta).toBeVisible()
  await expect(respuesta).toContainText(`${chat.autorIA}, `)
  await expect(page.getByText(chat.iaRespondiendo)).toBeVisible()

  // 4) Detener IA: la conversación queda a cargo de quien lo pide; se puede reactivar
  await page.getByRole('button', { name: chat.detenerIA }).click()
  await expect(page.getByRole('button', { name: chat.reactivarIA })).toBeVisible()
  await expect(page.getByText(chat.iaDetenida)).toBeVisible()
  const { data } = await admin().from('conversaciones').select('ia_pausada, agente_id').eq('id', id).single()
  expect(data).toMatchObject({ ia_pausada: true, agente_id: dueno.usuarioId })
  await page.getByRole('button', { name: chat.reactivarIA }).click()
  await expect(page.getByRole('button', { name: chat.detenerIA })).toBeVisible()

  // 5) Apagarla: el botón desaparece del chat
  await page.goto('/asistente')
  await page.getByRole('button', { name: textos.apagar }).click()
  await expect(page.getByText(textos.apagada)).toBeVisible()
  await page.goto(`/conversaciones/${id}`)
  await expect(page.getByRole('heading', { level: 2 }).first()).toBeVisible()
  await expect(page.getByRole('button', { name: chat.detenerIA })).toHaveCount(0)
})

test('el menú lateral se pliega a solo iconos en computador y lo recuerda', async ({ page }, info) => {
  test.skip((page.viewportSize()?.width ?? 0) < 1024, `Solo aplica en computador (${info.project.name})`)
  const menu = config.textos.menu
  await page.goto('/contactos')
  const lateral = page.getByRole('complementary')
  await page.getByRole('button', { name: menu.plegar }).click()
  await expect.poll(async () => (await lateral.boundingBox())?.width).toBeLessThan(100)
  await expect(lateral.getByText(menu.contactos, { exact: true })).toBeHidden()
  // Las opciones siguen funcionando (por su nombre accesible) y se recuerda al recargar
  await lateral.getByRole('link', { name: menu.oportunidades }).click()
  await expect(page).toHaveURL(/\/oportunidades$/)
  await page.reload()
  await page.getByRole('button', { name: menu.desplegar }).click()
  await expect(lateral.getByText(menu.contactos, { exact: true })).toBeVisible()
})

test('Configuración muestra al Dueño el paso a paso para conectar Zernio, con la dirección del webhook', async ({ page }) => {
  const guia = config.textos.guiaZernio
  await page.goto('/configuracion')
  await expect(page.getByRole('heading', { name: guia.titulo })).toBeVisible()
  for (const paso of Object.values(guia.pasos)) {
    await expect(page.getByRole('heading', { name: paso.titulo })).toBeVisible()
  }
  await expect(page.getByText(/\/functions\/v1\/zernio-webhook$/)).toBeVisible()
  // El botón del paso 4 lleva a Canales
  await page.getByRole('button', { name: guia.pasos.canales.boton }).click()
  await expect(page).toHaveURL(/\/canales$/)
})

test('Asistente IA y Configuración muestran al Dueño cómo conectar la llave de la IA y dejan probarla', async ({ page }) => {
  const guia = config.textos.guiaIA
  for (const ruta of ['/configuracion', '/asistente']) {
    await page.goto(ruta)
    await expect(page.getByRole('heading', { name: guia.titulo })).toBeVisible()
    for (const paso of Object.values(guia.pasos)) {
      await expect(page.getByRole('heading', { name: paso.titulo })).toBeVisible()
    }
    await expect(page.getByText(/supabase secrets set ANTHROPIC_API_KEY/)).toBeVisible()
    await expect(page.getByText('supabase secrets set OPENAI_API_KEY=tu-llave-de-openai')).toBeVisible()
  }
  // En las pruebas hay una llave guardada (simulada): el paso 2 queda listo y la prueba responde bien
  const lista = page.locator('[data-guia="ia"]')
  await expect(lista.locator('[data-paso="2"]')).toHaveAttribute('data-listo', 'si')
  await expect(lista.getByText(`${guia.pasos.secreto.bien} ${guia.proveedores.anthropic}.`)).toBeVisible()
  await page.route('**/functions/v1/ia-conversacion', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) }))
  await lista.getByRole('button', { name: guia.pasos.prueba.boton }).click()
  await expect(lista.getByText(guia.pasos.prueba.bien)).toBeVisible()
})

test.describe('como Agente', () => {
  test.use({ storageState: sesion('agente') })
  test('el Agente no ve el paso a paso de Zernio en Configuración', async ({ page }) => {
    await page.goto('/configuracion')
    await expect(page.getByRole('heading', { name: config.textos.configuracion.titulo })).toBeVisible()
    await expect(page.getByRole('heading', { name: config.textos.guiaZernio.titulo })).toHaveCount(0)
    await expect(page.getByRole('heading', { name: config.textos.guiaIA.titulo })).toHaveCount(0)
  })
})
