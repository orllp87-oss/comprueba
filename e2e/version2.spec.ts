import { config } from '../src/config'
import { expect, sesion, test } from './ayuda'
import { admin, como, conversacionSeed, limpiarSimuladas, simularMensaje } from './datos'

/**
 * Versión 2 en el navegador: etiquetas, plantillas de WhatsApp, archivos,
 * horario y reparto, opciones de la IA, campañas y unir contactos.
 * Las reglas (permisos, Zernio, no enviar dos veces) se prueban en pruebas/version-2.test.ts.
 */
const chat = config.textos.chat
const atencion = config.textos.atencion
const campanas = config.textos.campanas
const contactos = config.textos.contactos

test.use({ storageState: sesion('dueno') })

test.afterAll(async () => {
  const dueno = await como('dueno')
  await admin().from('etiquetas').delete().eq('negocio_id', dueno.negocioId).like('nombre', 'E2E %')
  await admin().from('campanas').delete().eq('negocio_id', dueno.negocioId).like('nombre', 'E2E %')
  await admin().from('ajustes_atencion').delete().eq('negocio_id', dueno.negocioId)
  await admin().from('ajustes_ia').update({ solo_fuera_de_horario: false, traspaso: true }).eq('negocio_id', dueno.negocioId)
  await limpiarSimuladas()
})

test('etiquetas: el Dueño crea una, la pone en una conversación y filtra la bandeja con ella', async ({ page }) => {
  const nombre = `E2E ${Date.now()}`
  page.on('dialog', (dialogo) => dialogo.accept())

  await page.goto('/atencion')
  await page.getByLabel(atencion.nuevaEtiqueta).fill(nombre)
  await page.getByRole('button', { name: atencion.agregar }).click()
  await expect(page.getByRole('list', { name: atencion.tituloEtiquetas }).getByText(nombre)).toBeVisible()

  const id = await simularMensaje(`Etiqueta ${Date.now()}`)
  await page.goto(`/conversaciones/${id}`)
  await page.getByRole('button', { name: chat.detalles }).click()
  const boton = page.getByRole('button', { name: nombre })
  await boton.click()
  await expect(boton).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Escape')

  // En la lista aparece la etiqueta y el filtro deja solo esa conversación
  await page.getByLabel('Filtrar por etiqueta').selectOption({ label: nombre })
  const lista = page.getByRole('list', { name: 'Conversaciones' })
  await expect(lista.getByRole('listitem')).toHaveCount(1)
  await expect(lista.getByText(nombre)).toBeVisible()

  // Al borrar la etiqueta desaparece de la conversación
  await page.goto('/atencion')
  await page.getByRole('button', { name: `Borrar la etiqueta ${nombre}` }).click()
  await expect(page.getByText(nombre)).toHaveCount(0)
  expect((await admin().from('conversacion_etiquetas').select('etiqueta_id').eq('conversacion_id', id)).data).toEqual([])
})

test('WhatsApp pasadas las 24 horas: se envía una plantilla aprobada', async ({ page }) => {
  const antigua = await conversacionSeed(4) // WhatsApp, último mensaje del cliente hace más de 24 horas
  const { data: antes } = await admin().from('conversaciones').select('*').eq('id', antigua.id).single()
  const { data: ultimo } = await admin().from('mensajes').select('id').eq('conversacion_id', antigua.id).order('id', { ascending: false }).limit(1).single()

  try {
    await page.goto(`/conversaciones/${antigua.id}`)
    await expect(page.getByText(chat.ventanaWhatsapp)).toBeVisible()
    await page.getByRole('button', { name: chat.enviarPlantilla }).click()

    const ventana = page.getByRole('dialog')
    await ventana.getByLabel(chat.elegirPlantilla).selectOption({ label: 'retomar conversacion' })
    await ventana.getByLabel(`${chat.datoPlantilla} 1`).fill('Carla')
    await expect(ventana.locator('[data-vista-previa]')).toContainText('Hola Carla, seguimos atentos a tu consulta.')
    await ventana.getByRole('button', { name: chat.enviarPlantilla }).click()

    const burbuja = page.locator('[data-direccion="saliente"]').filter({ hasText: 'Hola Carla, seguimos atentos' })
    await expect(burbuja).toBeVisible()
    await expect(burbuja).toContainText(chat.autorPlantilla.toLowerCase())
    const { data: guardado } = await admin().from('mensajes').select('plantilla').eq('conversacion_id', antigua.id).order('id', { ascending: false }).limit(1).single()
    expect(guardado?.plantilla).toMatchObject({ nombre: 'retomar_conversacion', variables: ['Carla'] })
  } finally {
    // La conversación de ejemplo queda como estaba (en demo, el "cliente" contesta solo unos segundos después)
    await page.waitForTimeout(6000)
    await admin().from('mensajes').delete().eq('conversacion_id', antigua.id).gt('id', ultimo!.id)
    const { id: _id, ...resto } = antes!
    await admin().from('conversaciones').update(resto).eq('id', antigua.id)
    await admin().from('notificaciones').delete().eq('enlace', `/conversaciones/${antigua.id}`).gt('creado_en', new Date(Date.now() - 60_000).toISOString())
  }
})

test('archivos: se adjunta una foto, se envía y queda en el chat', async ({ page }) => {
  // El simulador elige la red al azar: se busca una que acepte archivos con texto
  // (TikTok solo admite una imagen sin texto y Bluesky no admite archivos)
  let id = 0
  for (let intento = 0; intento < 20; intento++) {
    id = await simularMensaje(`Archivo ${Date.now()}`)
    const { data } = await admin().from('conversaciones').select('plataforma').eq('id', id).single()
    if (data && !['tiktok', 'bluesky'].includes(data.plataforma)) break
  }
  await page.goto(`/conversaciones/${id}`)
  await expect(page.locator('[data-direccion="entrante"]')).toHaveCount(1)

  // Un PNG de 1 píxel
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
  await page.getByLabel(chat.adjuntar, { exact: true }).setInputFiles({ name: 'catalogo.png', mimeType: 'image/png', buffer: png })
  await expect(page.getByText('catalogo.png')).toBeVisible()
  await page.getByLabel(chat.escribir).fill('Te envío el catálogo')
  await page.getByRole('button', { name: chat.enviar, exact: true }).click()

  const burbuja = page.locator('[data-direccion="saliente"]').filter({ hasText: 'Te envío el catálogo' })
  await expect(burbuja).toHaveAttribute('data-estado', /enviado|entregado|leido/)
  // La foto se abre desde el depósito con un enlace temporal
  await burbuja.getByRole('button', { name: /Abrir/ }).click()
  await expect(burbuja.getByRole('img', { name: 'catalogo.png' })).toBeVisible()

  const { data } = await admin().from('mensajes').select('adjuntos').eq('conversacion_id', id).eq('direccion', 'saliente').limit(1).single()
  expect(data?.adjuntos[0]).toMatchObject({ tipo: 'image', nombre: 'catalogo.png' })
  await admin().storage.from('adjuntos').remove([data!.adjuntos[0].ruta])
})

test('Atención y Asistente IA: el horario, el reparto y las opciones de la IA se guardan', async ({ page }) => {
  await page.goto('/atencion')
  await page.getByRole('switch', { name: atencion.usarHorario }).click()
  await page.getByRole('button', { name: 'Sábado' }).click()
  await page.getByLabel(atencion.cierra).fill('19:30')
  await page.getByRole('switch', { name: atencion.reparto }).click()
  await page.getByLabel(atencion.horasSinRespuesta).selectOption('4')
  await page.getByRole('button', { name: atencion.guardar }).click()
  await expect(page.getByText(atencion.guardado)).toBeVisible()

  await page.reload()
  await expect(page.getByRole('switch', { name: atencion.usarHorario })).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByRole('button', { name: 'Sábado' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByLabel(atencion.cierra)).toHaveValue('19:30')
  await expect(page.getByRole('switch', { name: atencion.reparto })).toHaveAttribute('aria-checked', 'true')

  const dueno = await como('dueno')
  const { data } = await admin().from('ajustes_atencion').select('dias, asignacion_automatica, horas_sin_respuesta').eq('negocio_id', dueno.negocioId).single()
  expect(data).toEqual({ dias: [1, 2, 3, 4, 5, 6], asignacion_automatica: true, horas_sin_respuesta: 4 })

  await page.goto('/asistente')
  const soloFuera = page.getByRole('switch', { name: config.textos.asistente.soloFueraDeHorario })
  await soloFuera.click()
  await expect(page.getByText(config.textos.asistente.opcionesGuardadas)).toBeVisible()
  await expect(soloFuera).toHaveAttribute('aria-checked', 'true')
  await expect.poll(async () => (await admin().from('ajustes_ia').select('solo_fuera_de_horario').eq('negocio_id', dueno.negocioId).maybeSingle()).data?.solo_fuera_de_horario).toBe(true)
})

test('campañas: se crea con una plantilla, se revisa a cuántas personas llega y se envía una sola vez', async ({ page }) => {
  const nombre = `E2E campaña ${Date.now()}`
  page.on('dialog', (dialogo) => dialogo.accept())

  await page.goto('/campanas')
  await expect(page.getByText('promocion del mes').first()).toBeVisible()
  await page.getByRole('button', { name: campanas.nueva }).first().click()

  const ventana = page.getByRole('dialog')
  await ventana.getByLabel(campanas.campoNombre).fill(nombre)
  await ventana.getByLabel(campanas.campoPlantilla).selectOption({ label: 'promocion del mes (WhatsApp (demo))' })
  await ventana.getByLabel(`${chat.datoPlantilla} 1`).fill('2x1 en tortas')
  await expect(ventana.getByText('Hola, este mes tenemos 2x1 en tortas.')).toBeVisible()
  await ventana.getByRole('button', { name: campanas.crear }).click()

  const fila = page.getByRole('listitem').filter({ hasText: nombre })
  await expect(fila).toContainText(campanas.estados.borrador)
  await expect(fila).toContainText(campanas.destinatarios)

  await fila.getByRole('button', { name: campanas.enviar }).click()
  await expect(fila).toContainText(campanas.estados.enviada)
  await expect(fila.getByRole('button', { name: campanas.enviar })).toHaveCount(0)
})

test('contactos: el Dueño une dos contactos que son la misma persona', async ({ page }) => {
  page.on('dialog', (dialogo) => dialogo.accept())
  const a = await simularMensaje(`Unir A ${Date.now()}`)
  const b = await simularMensaje(`Unir B ${Date.now()}`)
  const { data } = await admin().from('conversaciones').select('id, contacto_id, contacto:contactos(nombre)').in('id', [a, b]).order('id')
  const [principal, duplicado] = data as unknown as { id: number; contacto_id: number; contacto: { nombre: string } }[]
  test.skip(principal.contacto_id === duplicado.contacto_id, 'El simulador repitió el mismo contacto')
  // Nombres únicos para encontrarlos en la ventana
  await admin().from('contactos').update({ nombre: `Principal ${principal.id}` }).eq('id', principal.contacto_id)
  await admin().from('contactos').update({ nombre: `Duplicado ${duplicado.id}` }).eq('id', duplicado.contacto_id)

  await page.goto(`/contactos/${principal.contacto_id}`)
  await page.getByRole('button', { name: contactos.unir }).click()
  const ventana = page.getByRole('dialog')
  await ventana.getByLabel(contactos.unirBuscar).fill(`Duplicado ${duplicado.id}`)
  await ventana.getByRole('button', { name: `Unir Duplicado ${duplicado.id}` }).click()

  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect.poll(async () => (await admin().from('conversaciones').select('contacto_id').eq('id', duplicado.id).single()).data?.contacto_id).toBe(principal.contacto_id)
  expect((await admin().from('contactos').select('id').eq('id', duplicado.contacto_id)).data).toEqual([])
})
