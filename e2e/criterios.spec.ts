import type { Page } from '@playwright/test'
import { config } from '../src/config'
import { expect, sesion, test } from './ayuda'
import { admin, como, conversacionSeed, limpiarSimuladas, simularMensaje } from './datos'

/**
 * Criterios de aceptación del PRD (sección 13), probados como Dueña en el navegador
 * con el modo demo (sin Zernio). Los criterios del webhook, el envío por Zernio, el
 * respaldo y los permisos se prueban en pruebas/*.test.ts.
 */
const chat = config.textos.chat
const panel = config.textos.panelContacto
const estados = config.textos.estadosMensaje

test.use({ storageState: sesion('dueno') })
test.afterAll(() => limpiarSimuladas())

const caja = (page: Page) => page.getByLabel(chat.escribir)
const enviados = (page: Page) => page.locator('[data-direccion="saliente"]')
const texto = () => `Prueba ${Date.now()}-${Math.floor(Math.random() * 1000)}`

test('un mensaje nuevo aparece en la bandeja en segundos, sin recargar, y sube el contador de la pestaña', async ({ page }) => {
  await page.goto('/')
  const lista = page.getByRole('list', { name: 'Conversaciones' })
  await expect(lista.getByRole('listitem').first()).toBeVisible()
  const tituloAntes = await page.title()

  const mensaje = texto()
  await simularMensaje(mensaje)

  // Aparece arriba de la lista, con su contador de no leídos, sin recargar la página
  const primera = lista.getByRole('listitem').first()
  await expect(primera).toContainText(mensaje, { timeout: 8000 })
  await expect(primera).toContainText(config.textos.bandeja.sinAsignar)
  await expect(primera.getByLabel('1 sin leer')).toBeVisible()
  await expect.poll(() => page.title()).not.toBe(tituloAntes)
  expect(await page.title()).toMatch(/^\(\d+\+?\) /)
})

test('la respuesta enviada desde el CRM muestra su estado, y el mensaje del cliente llega al chat abierto', async ({ page }) => {
  const id = await simularMensaje(texto())
  await page.goto(`/conversaciones/${id}`)
  await expect(page.locator('[data-direccion="entrante"]')).toHaveCount(1)

  const respuesta = texto()
  await caja(page).fill(respuesta)
  await page.getByRole('button', { name: chat.enviar, exact: true }).click()

  // Aparece al instante y recorre los estados: enviado, entregado y leído
  const burbuja = enviados(page).filter({ hasText: respuesta })
  await expect(burbuja).toBeVisible()
  await expect(caja(page)).toHaveValue('')
  await expect(burbuja).toHaveAttribute('data-estado', /enviado|entregado|leido/)
  await expect(burbuja).toHaveAttribute('data-estado', 'leido', { timeout: 10_000 })
  await expect(burbuja).toContainText(estados.leido)
  await expect(burbuja).toContainText('Daniela Dueña')
  await expect(enviados(page)).toHaveCount(1) // no se duplicó

  // El "cliente" de demostración contesta: llega al chat sin recargar
  await expect(page.locator('[data-direccion="entrante"]')).toHaveCount(2, { timeout: 10_000 })

  // Al responder una conversación sin asignar, queda asignada a quien respondió
  const { data } = await admin().from('conversaciones').select('agente_id').eq('id', id).single()
  expect(data?.agente_id).toBe((await como('dueno')).usuarioId)
})

test('abrir la conversación la marca como leída', async ({ page }) => {
  const id = await simularMensaje(texto())
  await page.goto(`/conversaciones/${id}`)
  await expect(page.locator('[data-direccion="entrante"]')).toHaveCount(1)
  await expect.poll(async () => (await admin().from('conversaciones').select('no_leidos').eq('id', id).single()).data?.no_leidos).toBe(0)
})

test('WhatsApp fuera de la ventana de 24 horas: la caja se desactiva y explica por qué', async ({ page }) => {
  const antigua = await conversacionSeed(4) // WhatsApp, último mensaje del cliente hace más de 24 horas
  await page.goto(`/conversaciones/${antigua.id}`)
  await expect(page.getByText(chat.ventanaWhatsapp)).toBeVisible()
  await expect(caja(page)).toBeDisabled()
  await expect(page.getByRole('button', { name: chat.enviar, exact: true })).toBeDisabled()
  await expect(page.getByRole('button', { name: chat.sugerir })).toBeDisabled()

  // Dentro de las 24 horas sí se puede escribir
  const reciente = await conversacionSeed(1)
  await page.goto(`/conversaciones/${reciente.id}`)
  await expect(page.locator('[data-direccion]').first()).toBeVisible()
  await expect(caja(page)).toBeEnabled()
  await expect(page.getByText(chat.ventanaWhatsapp)).toHaveCount(0)
})

test('la sugerencia de la IA queda editable en la caja y nunca se envía sola', async ({ page }) => {
  const id = await simularMensaje('¿Cuánto cuesta el envío a Cuenca?')
  await page.route('**/functions/v1/ia-conversacion', (ruta) =>
    ruta.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ texto: 'El envío a Cuenca cuesta $5 y llega en 24 horas.' }) }),
  )
  await page.goto(`/conversaciones/${id}`)
  await expect(page.locator('[data-direccion="entrante"]')).toHaveCount(1)

  await page.getByRole('button', { name: chat.sugerir }).click()
  await expect(caja(page)).toHaveValue('El envío a Cuenca cuesta $5 y llega en 24 horas.')
  await expect(page.getByText(chat.sugerenciaLista)).toBeVisible()

  // No se envió nada: sigue sin haber mensajes salientes, en pantalla y en la base de datos
  await page.waitForTimeout(1500)
  await expect(enviados(page)).toHaveCount(0)
  const { count } = await admin().from('mensajes').select('id', { count: 'exact', head: true }).eq('conversacion_id', id).eq('direccion', 'saliente')
  expect(count).toBe(0)

  // Se puede editar antes de enviar
  await caja(page).fill('El envío a Cuenca cuesta $5. ¿Te lo preparo?')
  await page.getByRole('button', { name: chat.enviar, exact: true }).click()
  await expect(enviados(page).filter({ hasText: '¿Te lo preparo?' })).toBeVisible()
})

test('si la IA falla, hay un aviso claro y el chat sigue funcionando', async ({ page, consola }) => {
  consola.permitir(/502|Bad Gateway/)
  const id = await simularMensaje(texto())
  await page.route('**/functions/v1/ia-conversacion', (ruta) =>
    ruta.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ error: 'La IA no pudo responder en este momento. Inténtalo de nuevo.' }) }),
  )
  await page.goto(`/conversaciones/${id}`)
  await page.getByRole('button', { name: chat.sugerir }).click()
  await expect(page.getByRole('alert')).toContainText('La IA no pudo responder en este momento')
  await page.getByRole('button', { name: chat.resumir }).click()
  await expect(page.getByRole('alert')).toContainText('La IA no pudo responder en este momento')

  const manual = texto()
  await caja(page).fill(manual)
  await page.getByRole('button', { name: chat.enviar, exact: true }).click()
  await expect(enviados(page).filter({ hasText: manual })).toBeVisible()
})

test('"Resumir" muestra el resumen en 3 líneas', async ({ page }) => {
  const seed = await conversacionSeed(2)
  await page.route('**/functions/v1/ia-conversacion', (ruta) =>
    ruta.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ texto: 'Quiere: precios.\nSe le ofreció: la lista.\nFalta: confirmar el pedido.' }) }),
  )
  await page.goto(`/conversaciones/${seed.id}`)
  await page.getByRole('button', { name: chat.resumir }).click()
  await expect(page.getByText(chat.tituloResumen)).toBeVisible()
  await expect(page.getByText('Falta: confirmar el pedido.')).toBeVisible()
})

test('una respuesta rápida se inserta con el nombre del cliente y del agente', async ({ page }) => {
  const seed = await conversacionSeed(1) // Camila Torres
  await page.goto(`/conversaciones/${seed.id}`)
  await page.getByRole('button', { name: chat.respuestaRapida }).click()
  await page.getByRole('option', { name: /^Saludo/ }).click()
  await expect(caja(page)).toHaveValue('¡Hola Camila! Soy Daniela. Gracias por escribirnos, ¿en qué te puedo ayudar?')
  await caja(page).fill('')
})

test('sin conexión: aviso, no se puede enviar y el texto escrito no se pierde', async ({ page, context }) => {
  const seed = await conversacionSeed(1)
  await page.goto(`/conversaciones/${seed.id}`)
  await expect(page.locator('[data-direccion]').first()).toBeVisible()
  await caja(page).fill('Texto que no se debe perder')

  await context.setOffline(true)
  await expect(page.getByText(chat.sinConexion)).toBeVisible()
  await expect(page.getByRole('button', { name: chat.enviar, exact: true })).toBeDisabled()
  await expect(caja(page)).toHaveValue('Texto que no se debe perder')

  await context.setOffline(false)
  await expect(page.getByText(chat.sinConexion)).toHaveCount(0)
  // Aunque se recargue la página, el borrador sigue ahí
  await page.reload()
  await expect(caja(page)).toHaveValue('Texto que no se debe perder')
  await caja(page).fill('')
})

test('adjuntos, sticker, reacción y envío fallido se muestran en el chat', async ({ page }) => {
  // n.º 2: sticker y un envío fallido. n.º 3: reacción. n.º 4: foto.
  await page.goto(`/conversaciones/${(await conversacionSeed(2)).id}`)
  await expect(page.getByText(chat.marcadores.sticker, { exact: true })).toBeVisible()
  const fallido = page.locator('[data-estado="fallo"]')
  await expect(fallido).toContainText(estados.fallo)
  await expect(fallido).toContainText('Ejemplo de envío fallido')
  await expect(fallido.getByRole('button', { name: chat.reintentar })).toBeVisible()

  await page.goto(`/conversaciones/${(await conversacionSeed(3)).id}`)
  await expect(page.getByText(`${chat.marcadores.reaccion} 👍`)).toBeVisible()

  await page.goto(`/conversaciones/${(await conversacionSeed(4)).id}`)
  const foto = page.getByRole('img', { name: chat.marcadores.foto })
  await expect(foto).toBeVisible()
  expect(await foto.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)
})

test('asignar, cerrar y reabrir una conversación', async ({ page }) => {
  const id = await simularMensaje(texto())
  await page.goto(`/conversaciones/${id}`)
  await page.getByRole('button', { name: chat.detalles }).click()
  const detalles = page.getByRole('dialog', { name: panel.titulo })

  // La Dueña la asigna a un agente
  await detalles.getByLabel(panel.asignacion).selectOption({ label: 'Sofía Agente' })
  await expect.poll(async () => (await admin().from('conversaciones').select('agente_id').eq('id', id).single()).data?.agente_id).toBe((await como('agente2')).usuarioId)

  // La cierra: sale de la bandeja activa y aparece en "Cerradas"
  await detalles.getByRole('button', { name: panel.cerrar }).click()
  await expect(detalles.getByRole('button', { name: panel.reabrir })).toBeVisible()
  await detalles.getByRole('button', { name: 'Cerrar', exact: true }).click()
  await expect(page.getByText(chat.cerrada)).toBeVisible()
  await expect(caja(page)).toBeDisabled()

  // Si el cliente vuelve a escribir, se reabre sola con el mismo agente
  const dueno = await como('dueno')
  await dueno.db.rpc('simular_mensaje_demo', { p_negocio: dueno.negocioId, p_conversacion: id, p_texto: 'Hola otra vez' })
  await expect(caja(page)).toBeEnabled({ timeout: 8000 })
  await expect(page.getByText(chat.cerrada)).toHaveCount(0)
  const { data } = await admin().from('conversaciones').select('estado, agente_id').eq('id', id).single()
  expect(data).toEqual({ estado: 'abierta', agente_id: (await como('agente2')).usuarioId })
})

test('oportunidades: exigen próxima acción, monto al ganar y motivo al perder', async ({ page }) => {
  const oportunidades = config.textos.oportunidades
  const id = await simularMensaje(texto())
  const titulo = `Venta ${texto()}`
  await page.goto(`/conversaciones/${id}`)
  await page.getByRole('button', { name: chat.detalles }).click()
  await page.getByRole('dialog', { name: panel.titulo }).getByRole('button', { name: panel.crearOportunidad }).click()

  // Sin próxima acción no se crea
  const formulario = page.getByRole('dialog', { name: oportunidades.nueva })
  await formulario.getByLabel(oportunidades.campoTitulo).fill(titulo)
  await formulario.getByLabel(new RegExp(oportunidades.campoMonto)).fill('500')
  await formulario.getByRole('button', { name: 'Guardar' }).click()
  await expect(formulario.getByRole('alert')).toHaveText(oportunidades.faltaAccion)
  await formulario.getByLabel(oportunidades.campoAccion, { exact: true }).fill('Enviar la cotización')
  await formulario.getByRole('button', { name: 'Guardar' }).click()
  await expect(formulario).toHaveCount(0)

  // Aparece en el tablero, en "Nueva"
  await page.goto('/oportunidades')
  const columna = (etapa: string) => page.getByRole('region', { name: config.textos.etapas[etapa], exact: true })
  await columna('nueva').getByRole('button', { name: new RegExp(titulo) }).click()
  const editar = page.getByRole('dialog', { name: oportunidades.editar })

  // Ganada exige el monto final
  await editar.getByLabel(oportunidades.campoEtapa).selectOption('ganada')
  await editar.getByRole('button', { name: 'Guardar' }).click()
  await expect(editar.getByRole('alert')).toHaveText(oportunidades.faltaMonto)

  // Perdida exige el motivo
  await editar.getByLabel(oportunidades.campoEtapa).selectOption('perdida')
  await editar.getByRole('button', { name: 'Guardar' }).click()
  await expect(editar.getByRole('alert')).toHaveText(oportunidades.faltaMotivo)

  // Con el monto final sí pasa a Ganada
  await editar.getByLabel(oportunidades.campoEtapa).selectOption('ganada')
  await editar.getByLabel(new RegExp(oportunidades.campoMontoFinal)).fill('480')
  await editar.getByRole('button', { name: 'Guardar' }).click()
  await expect(editar).toHaveCount(0)
  await expect(columna('ganada').getByRole('button', { name: new RegExp(titulo) })).toBeVisible()
  await expect(columna('nueva').getByRole('button', { name: new RegExp(titulo) })).toHaveCount(0)

  await admin().from('oportunidades').delete().eq('titulo', titulo)
})

test('los 3 reportes se muestran y cada uno se exporta a Excel', async ({ page }) => {
  const reportes = config.textos.reportes
  await page.goto('/reportes')
  await expect(page.locator('main .animate-pulse')).toHaveCount(0)
  for (const titulo of [reportes.conversaciones, reportes.agentes, reportes.oportunidades, reportes.cerradas]) {
    await expect(page.getByRole('heading', { name: titulo, exact: true })).toBeVisible()
  }
  // Una cifra contra la base de datos: mensajes enviados por Andrés este mes
  const agente = await como('agente')
  const inicioDeMes = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString()
  const { count } = await admin().from('mensajes').select('id', { count: 'exact', head: true })
    .eq('autor_id', agente.usuarioId).eq('direccion', 'saliente').neq('estado', 'fallo').gte('creado_en', inicioDeMes)
  const fila = page.getByRole('row').filter({ hasText: 'Andrés Agente' }).first()
  await expect(fila.getByRole('cell').last()).toHaveText(String(count))

  const botones = page.getByRole('button', { name: reportes.exportar })
  await expect(botones).toHaveCount(4)
  for (let i = 0; i < 4; i++) {
    const [descarga] = await Promise.all([page.waitForEvent('download'), botones.nth(i).click()])
    expect(descarga.suggestedFilename()).toMatch(/\.xlsx$/)
  }
})

test('la guía de inicio marca sola las misiones cumplidas', async ({ page }) => {
  await page.goto('/primeros-pasos')
  const mision = (clave: string) => page.locator(`[data-mision="${clave}"]`)
  // Con los datos de ejemplo: perfil completo, hay respuestas rápidas y hay oportunidades.
  // Los canales de demostración no cuentan como canal conectado ni como mensajes reales.
  for (const clave of ['datos_negocio', 'respuesta_rapida', 'oportunidad']) await expect(mision(clave)).toHaveAttribute('data-lista', 'true')
  for (const clave of ['canal_conectado', 'primer_mensaje', 'primera_respuesta']) await expect(mision(clave)).toHaveAttribute('data-lista', 'false')
  await expect(page.getByText(/\d de 7/)).toBeVisible()

  // Si se borra el teléfono del perfil, la primera misión se desmarca sola al volver a mirar
  const dueno = await como('dueno')
  await dueno.db.from('perfiles').update({ telefono: null }).eq('id', dueno.usuarioId)
  await page.reload()
  await expect(mision('datos_negocio')).toHaveAttribute('data-lista', 'false')
  await dueno.db.from('perfiles').update({ telefono: '+593 99 000 0001' }).eq('id', dueno.usuarioId)
  await page.reload()
  await expect(mision('datos_negocio')).toHaveAttribute('data-lista', 'true')
})

test('Canales: muestra el webhook y el modo demo simula un mensaje', async ({ page }) => {
  const canales = config.textos.canales
  await page.goto('/canales')
  await expect(page.locator('main .animate-pulse')).toHaveCount(0)
  await expect(page.getByText(/\/functions\/v1\/zernio-webhook$/)).toBeVisible()
  await expect(page.getByText('WhatsApp (demo)')).toBeVisible()

  await page.getByRole('button', { name: canales.simular }).click()
  await expect(page.getByText(canales.simulado)).toBeVisible()
  await page.getByRole('button', { name: 'Abrir la conversación' }).click()
  await expect(page).toHaveURL(/\/conversaciones\/\d+$/)
  await expect(page.locator('[data-direccion="entrante"]')).toHaveCount(1)
})

test('respuestas rápidas: crear, editar y borrar', async ({ page }) => {
  const respuestas = config.textos.respuestas
  const titulo = `Prueba ${Date.now()}`
  await page.goto('/respuestas-rapidas')
  await page.getByRole('button', { name: respuestas.nueva }).first().click()
  const formulario = page.getByRole('dialog')
  await formulario.getByLabel(respuestas.campoTitulo).fill(titulo)
  await formulario.getByLabel(respuestas.campoTexto).fill('Hola {nombre}, te escribe {agente}.')
  await formulario.getByRole('button', { name: 'Guardar' }).click()

  const fila = page.getByRole('listitem').filter({ hasText: titulo })
  await expect(fila).toContainText('Hola {nombre}, te escribe {agente}.')
  await fila.getByRole('button', { name: 'Editar' }).click()
  await page.getByRole('dialog').getByLabel(respuestas.campoTexto).fill('Texto cambiado')
  await page.getByRole('dialog').getByRole('button', { name: 'Guardar' }).click()
  await expect(fila).toContainText('Texto cambiado')

  page.once('dialog', (dialogo) => dialogo.accept())
  await fila.getByRole('button', { name: `Borrar ${titulo}` }).click()
  await expect(fila).toHaveCount(0)
})

test('contactos: buscar, abrir la ficha y editar los datos', async ({ page }) => {
  const contactos = config.textos.contactos
  await page.goto('/contactos')
  await page.getByLabel(contactos.buscar).fill('Camila')
  await expect(page.getByRole('row')).toHaveCount(2) // encabezado + Camila Torres
  await page.getByRole('row').filter({ hasText: 'Camila Torres' }).click()
  await expect(page.getByRole('heading', { name: 'Camila Torres', level: 1 })).toBeVisible()
  for (const titulo of [contactos.tituloDatos, contactos.tituloCanales, contactos.tituloConversaciones, contactos.tituloOportunidades]) {
    await expect(page.getByRole('heading', { name: titulo, exact: true })).toBeVisible()
  }
  await expect(page.getByText('Pedido de 20 unidades')).toBeVisible()

  await page.getByLabel('Notas').fill('Nota de la prueba')
  await page.getByRole('button', { name: 'Guardar' }).click()
  await expect(page.getByText(contactos.guardado)).toBeVisible()
  await page.reload()
  await expect(page.getByLabel('Notas')).toHaveValue('Nota de la prueba')
  await admin().from('contactos').update({ notas: null }).eq('nombre', 'Camila Torres')
})

test('no se puede desactivar a un agente con conversaciones abiertas: pide reasignarlas', async ({ page, consola }) => {
  consola.permitir(/400|Bad Request/) // la base de datos rechaza la acción: es lo esperado
  await page.goto('/equipo')
  const fila = page.getByRole('listitem').filter({ hasText: 'agente2@ejemplo.test' })
  page.once('dialog', (dialogo) => dialogo.accept())
  await fila.getByRole('button', { name: 'Desactivar' }).click()
  await expect(page.getByRole('alert')).toContainText('Reasígnalas en la bandeja antes de desactivarla')
  await expect(fila.getByRole('button', { name: 'Desactivar' })).toBeVisible()
})

test('si falta la llave de Zernio, Canales explica cómo configurarla y el modo demo sigue disponible', async ({ page }) => {
  const canales = config.textos.canales
  // Se simula la respuesta del servidor cuando todavía no se guardó ZERNIO_API_KEY
  await page.route('**/functions/v1/zernio-canales', (ruta) =>
    ruta.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        ok: true, llave_configurada: false, secreto_webhook_configurado: false, respaldo_configurado: false, url_webhook: '',
        api: { ok: false, error: null },
        integracion: { perfil_creado: false, llave_verificada_en: null, ultima_sincronizacion_en: null, ultimo_error: null, ultimo_evento_en: null, eventos_con_error: 0, hay_demo: true },
      }),
    }),
  )
  await page.goto('/canales')
  await expect(page.getByText(canales.sinLlaveTitulo)).toBeVisible()
  await expect(page.getByText(/npx supabase secrets set ZERNIO_API_KEY=/)).toBeVisible()
  await expect(page.getByText('Sin configurar', { exact: true })).toBeVisible()
  // No se puede conectar una cuenta todavía, pero el modo demo funciona
  await expect(page.getByRole('button', { name: `${canales.conectar} WhatsApp` })).toBeDisabled()
  await expect(page.getByRole('button', { name: canales.simular })).toBeEnabled()
  // Y el resto del CRM sigue funcionando
  await page.getByRole('link', { name: config.textos.menu.bandeja, exact: true }).click()
  await expect(page.getByRole('list', { name: 'Conversaciones' }).getByRole('listitem').first()).toBeVisible()
})
