import { config } from '../src/config'
import { expect, sesion, test } from './ayuda'
import { admin, como, conversacionSeed } from './datos'

/**
 * Conexiones en el navegador: llaves de API, avisos a otras apps y la actividad
 * que otras apps avisan sobre un contacto. Las reglas (permisos, firma,
 * reintentos, API) se prueban en pruebas/conexiones.test.ts.
 */
const textos = config.textos.conexiones

test.use({ storageState: sesion('dueno') })

test.afterAll(async () => {
  const dueno = await como('dueno')
  await admin().from('llaves_api').delete().eq('negocio_id', dueno.negocioId).like('nombre', 'E2E %')
  await admin().from('webhooks_salientes').delete().eq('negocio_id', dueno.negocioId).like('nombre', 'E2E %')
  await admin().from('eventos_salientes').delete().eq('negocio_id', dueno.negocioId)
  await admin().from('actividad_externa').delete().eq('negocio_id', dueno.negocioId).eq('app', 'agenda')
})

test('el Dueño crea una llave (se ve una sola vez), la usa otra app y la revoca', async ({ page, request }) => {
  const nombre = `E2E ${Date.now()}`
  page.on('dialog', (dialogo) => dialogo.accept())

  await page.goto('/conexiones')
  await expect(page.getByText(/\/functions\/v1\/api$/)).toBeVisible()
  await page.getByRole('button', { name: textos.nuevaLlave }).click()
  await page.getByLabel(textos.campoNombreLlave).fill(nombre)
  await page.getByRole('button', { name: textos.crearLlave }).click()

  await expect(page.getByRole('heading', { name: textos.llaveCreada })).toBeVisible()
  const llave = (await page.locator('[data-llave-nueva] pre').innerText()).trim()
  expect(llave).toMatch(/^via_[0-9a-f]{64}$/)
  await page.getByRole('button', { name: 'Listo' }).click()

  // En la lista solo queda el inicio de la llave, nunca completa
  const fila = page.getByRole('list', { name: textos.tituloLlaves }).getByRole('listitem').filter({ hasText: nombre })
  await expect(fila).toContainText(llave.slice(0, 12))
  await expect(page.getByText(llave)).toHaveCount(0)

  // Otra app la usa: funciona, y después de revocarla ya no
  const api = `${process.env.VITE_SUPABASE_URL}/functions/v1/api`
  expect((await request.get(api, { headers: { Authorization: `Bearer ${llave}` } })).status()).toBe(200)
  await fila.getByRole('button', { name: `${textos.revocar} ${nombre}` }).click()
  await expect(fila).toContainText(textos.revocada)
  expect((await request.get(api, { headers: { Authorization: `Bearer ${llave}` } })).status()).toBe(401)
})

test('el Dueño crea un aviso a otra app, lo edita y lo borra', async ({ page }) => {
  const nombre = `E2E aviso ${Date.now()}`
  page.on('dialog', (dialogo) => dialogo.accept())

  await page.goto('/conexiones')
  await page.getByRole('button', { name: textos.nuevoAviso }).click()
  const ventana = page.getByRole('dialog')
  await ventana.getByLabel(textos.campoNombreAviso).fill(nombre)

  // Una dirección insegura no se acepta
  await ventana.getByLabel(textos.campoUrl).fill('http://ejemplo.com/avisos')
  await ventana.getByRole('button', { name: textos.guardar }).click()
  await expect(ventana.getByText(/debe empezar con https/)).toBeVisible()

  await ventana.getByLabel(textos.campoUrl).fill('https://otra-app.ejemplo.test/functions/v1/api/eventos')
  await ventana.getByRole('button', { name: textos.eventos['oportunidad.ganada'] }).click()
  await ventana.getByRole('button', { name: textos.guardar }).click()

  const fila = page.getByRole('list', { name: textos.tituloAvisos }).getByRole('listitem').filter({ hasText: nombre })
  await expect(fila).toContainText('otra-app.ejemplo.test')
  await expect(fila).toContainText(textos.eventos['oportunidad.ganada'])
  await expect(fila).toContainText(textos.estadoSinEnvios)

  // Al editarlo se ve su secreto y se puede pausar
  await fila.getByRole('button', { name: `Editar ${nombre}` }).click()
  await expect(page.getByRole('dialog').getByText(textos.secreto)).toBeVisible()
  await page.getByRole('dialog').getByRole('switch', { name: textos.activo }).click()
  await page.getByRole('dialog').getByRole('button', { name: textos.guardar }).click()
  await expect(fila).toContainText(textos.pausado)
  await expect(fila.getByRole('button', { name: textos.probar })).toBeDisabled()

  await fila.getByRole('button', { name: `${textos.borrar} ${nombre}` }).click()
  await expect(fila).toHaveCount(0)
})

test('lo que otra app avisa de un cliente aparece en su ficha y en el panel del chat', async ({ page }) => {
  const ejemplo = await conversacionSeed(2)
  const dueno = await como('dueno')
  await admin().from('actividad_externa').insert({
    negocio_id: dueno.negocioId, app: 'agenda', evento_id: `e2e-${Date.now()}`, tipo: 'cita.agendada', contacto_id: ejemplo.contacto_id,
    titulo: 'Cita agendada: Corte de cabello', detalle: 'Con Laura, 30 minutos', fecha: '2027-01-15T15:00:00Z',
  })

  await page.goto(`/contactos/${ejemplo.contacto_id}`)
  const tarjeta = page.locator('[data-actividad-externa]')
  await expect(tarjeta.getByText('Cita agendada: Corte de cabello')).toBeVisible()
  await expect(tarjeta.getByText('Con Laura, 30 minutos')).toBeVisible()
  await expect(tarjeta.getByText(textos.apps.agenda)).toBeVisible()

  await page.goto(`/conversaciones/${ejemplo.id}`)
  await page.getByRole('button', { name: config.textos.chat.detalles }).click()
  await expect(page.getByRole('dialog').getByText('Cita agendada: Corte de cabello')).toBeVisible()
})

test.describe('como Agente', () => {
  test.use({ storageState: sesion('agente') })
  test('el Agente no entra a Conexiones', async ({ page }) => {
    await page.goto('/conexiones')
    await expect(page.getByRole('heading', { name: textos.tituloLlaves })).toHaveCount(0)
    await expect(page.getByRole('link', { name: config.textos.menu.conexiones })).toHaveCount(0)
  })
})
