import { config } from '../src/config'
import { expect, sesion, test } from './ayuda'
import { admin, como, conversacionSeed, limpiarSimuladas, simularMensaje } from './datos'

/**
 * El día a día del Agente (PRD 2 y 5): toma conversaciones sin asignar, responde,
 * crea sus oportunidades y cierra lo suyo.
 */
const chat = config.textos.chat
const panel = config.textos.panelContacto
const bandeja = config.textos.bandeja

test.use({ storageState: sesion('agente') })
test.afterAll(() => limpiarSimuladas())

test('una conversación nueva sin asignar le aparece en vivo y, al responderla, queda asignada a él', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('tab', { name: new RegExp(`^${bandeja.filtros.sinAsignar}`) }).click()
  const lista = page.getByRole('list', { name: 'Conversaciones' })
  await expect(lista.getByRole('listitem').first()).toBeVisible()

  const mensaje = `Consulta ${Date.now()}`
  const id = await simularMensaje(mensaje)
  await expect(lista.getByRole('listitem').first()).toContainText(mensaje, { timeout: 8000 })

  await lista.getByRole('link', { name: new RegExp(mensaje) }).click()
  await expect(page).toHaveURL(new RegExp(`/conversaciones/${id}$`))
  await page.getByLabel(chat.escribir).fill('Hola, soy Andrés. ¿En qué te ayudo?')
  await page.getByRole('button', { name: chat.enviar, exact: true }).click()
  await expect(page.locator('[data-direccion="saliente"]')).toContainText('Andrés Agente')

  const agente = await como('agente')
  await expect.poll(async () => (await admin().from('conversaciones').select('agente_id').eq('id', id).single()).data?.agente_id).toBe(agente.usuarioId)

  // Ya es suya: pasa a "Mías" y desaparece de "Sin asignar"
  await page.getByRole('link', { name: config.textos.menu.bandeja, exact: true }).click()
  await page.getByRole('tab', { name: new RegExp(`^${bandeja.filtros.mias}`) }).click()
  await expect(lista.getByRole('link', { name: /Hola, soy Andrés/ })).toBeVisible()
})

test('puede tomar una conversación sin asignar, pero no elegir a otra persona', async ({ page }) => {
  const id = await simularMensaje(`Para tomar ${Date.now()}`)
  await page.goto(`/conversaciones/${id}`)
  await page.getByRole('button', { name: chat.detalles }).click()
  const detalles = page.getByRole('dialog', { name: panel.titulo })

  // No hay lista para reasignar ni botón de cerrar hasta que la toma
  await expect(detalles.getByLabel(panel.asignacion)).toHaveCount(0)
  await expect(detalles.getByRole('button', { name: panel.cerrar })).toHaveCount(0)
  await detalles.getByRole('button', { name: panel.tomar }).click()
  await expect(detalles.getByText('Andrés Agente')).toBeVisible()
  await expect(detalles.getByRole('button', { name: panel.tomar })).toHaveCount(0)

  // Ahora sí la puede cerrar
  await detalles.getByRole('button', { name: panel.cerrar }).click()
  await expect(detalles.getByRole('button', { name: panel.reabrir })).toBeVisible()
  const { data } = await admin().from('conversaciones').select('estado').eq('id', id).single()
  expect(data?.estado).toBe('cerrada')
})

test('crea una oportunidad desde su conversación y solo ve las suyas en el tablero', async ({ page }) => {
  const oportunidades = config.textos.oportunidades
  const propia = await conversacionSeed(1)
  const titulo = `Oportunidad del agente ${Date.now()}`
  await page.goto(`/conversaciones/${propia.id}`)
  await page.getByRole('button', { name: chat.detalles }).click()
  await page.getByRole('dialog', { name: panel.titulo }).getByRole('button', { name: panel.crearOportunidad }).click()

  const formulario = page.getByRole('dialog', { name: oportunidades.nueva })
  // El Agente no elige a quién le toca: es suya
  await expect(formulario.getByLabel(oportunidades.campoAgente)).toHaveCount(0)
  await formulario.getByLabel(oportunidades.campoTitulo).fill(titulo)
  await formulario.getByLabel(oportunidades.campoAccion, { exact: true }).fill('Llamar el lunes')
  await formulario.getByRole('button', { name: 'Guardar' }).click()
  await expect(formulario).toHaveCount(0)
  await expect(page.getByRole('dialog', { name: panel.titulo }).getByRole('button', { name: new RegExp(titulo) })).toBeVisible()

  await page.goto('/oportunidades')
  await expect(page.getByRole('button', { name: new RegExp(titulo) })).toBeVisible()
  // Las tarjetas que ve son todas suyas (hay oportunidades de la Dueña y de Sofía que no aparecen)
  const tarjetas = page.locator('main section button')
  await expect(tarjetas.first()).toBeVisible()
  for (const tarjeta of await tarjetas.allInnerTexts()) expect(tarjeta).toContain('Andrés Agente')
  await expect(page.getByText('Renovación anual')).toHaveCount(0) // es de la Dueña

  await admin().from('oportunidades').delete().eq('titulo', titulo)
})

test('en Contactos ve solo las personas de sus conversaciones y de las sin asignar', async ({ page }) => {
  await page.goto('/contactos')
  await expect(page.locator('main .animate-pulse')).toHaveCount(0)
  await expect(page.getByRole('row').filter({ hasText: 'Camila Torres' })).toBeVisible() // suya
  await expect(page.getByRole('row').filter({ hasText: 'Lucía Paredes' })).toBeVisible() // sin asignar
  await expect(page.getByRole('row').filter({ hasText: 'Sebastián Mora' })).toHaveCount(0) // de la Dueña
  // Y la ficha de un contacto ajeno no se abre ni por enlace
  const ajena = await conversacionSeed(4)
  await page.goto(`/contactos/${ajena.contacto_id}`)
  await expect(page.getByText(config.textos.contactos.noEncontrado)).toBeVisible()
})
