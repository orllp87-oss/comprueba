import { config } from '../src/config'
import { expect, sesion, test, USUARIOS } from './ayuda'
import { conversacionSeed } from './datos'

/**
 * Qué ve y qué puede hacer cada rol (PRD 2). La pantalla oculta lo que no le toca;
 * la seguridad real está en la base de datos, con RLS (ver pruebas/permisos.test.ts).
 */
const menu = config.textos.menu
const bandeja = config.textos.bandeja
const SOLO_CON_PERMISO = 'Solo quien tiene permiso puede cambiarlo.'
const SIN_ACCESO = 'No tienes acceso a esta sección'

test.describe('Dueño', () => {
  test.use({ storageState: sesion('dueno') })

  test('ve todo el menú, todas las conversaciones, invita y edita el negocio', async ({ page }) => {
    await page.goto('/')
    const navegacion = page.getByRole('navigation')
    for (const opcion of Object.values(menu).filter((texto) => ![menu.cerrarSesion, menu.plegar, menu.desplegar].includes(texto))) {
      await expect(navegacion.getByRole('link', { name: opcion, exact: true })).toBeVisible()
    }
    // Filtros de la bandeja: el Dueño tiene "Todas"
    for (const filtro of Object.values(bandeja.filtros)) {
      await expect(page.getByRole('tab', { name: new RegExp(`^${filtro}`) })).toBeVisible()
    }
    // Ve una conversación asignada a otra persona (la n.º 3 es de la segunda agente)
    const ajena = await conversacionSeed(3)
    await page.goto(`/conversaciones/${ajena.id}`)
    await expect(page.getByRole('heading', { name: ajena.contacto.nombre })).toBeVisible()
    await expect(page.locator('[data-direccion]').first()).toBeVisible()

    await page.goto('/equipo')
    await expect(page.getByText(config.textos.equipo.tituloInvitar)).toBeVisible()
    await page.goto('/configuracion')
    await expect(page.getByText(SOLO_CON_PERMISO)).toHaveCount(0)
  })
})

test.describe('Agente', () => {
  test.use({ storageState: sesion('agente') })

  test('solo ve su menú, sus conversaciones y las que están sin asignar', async ({ page }) => {
    await page.goto('/')
    const navegacion = page.getByRole('navigation')
    for (const opcion of [menu.bandeja, menu.contactos, menu.oportunidades, menu.reportes, menu.configuracion]) {
      await expect(navegacion.getByRole('link', { name: opcion, exact: true })).toBeVisible()
    }
    for (const opcion of [menu.canales, menu.equipo, menu.respuestas, menu.primerosPasos, menu.asistente]) {
      await expect(navegacion.getByRole('link', { name: opcion, exact: true })).toHaveCount(0)
    }

    // Filtros: no existe "Todas"
    await expect(page.getByRole('tab', { name: new RegExp(`^${bandeja.filtros.mias}`) })).toBeVisible()
    await expect(page.getByRole('tab', { name: new RegExp(`^${bandeja.filtros.sinAsignar}`) })).toBeVisible()
    await expect(page.getByRole('tab', { name: new RegExp(`^${bandeja.filtros.todas}`) })).toHaveCount(0)

    // En "Mías" solo hay conversaciones suyas; en "Sin asignar", las que nadie tomó
    const lista = page.getByRole('list', { name: 'Conversaciones' })
    await expect(lista.getByRole('listitem').first()).toBeVisible()
    for (const texto of await lista.getByRole('listitem').allInnerTexts()) expect(texto).toContain('Andrés Agente')
    await page.getByRole('tab', { name: new RegExp(`^${bandeja.filtros.sinAsignar}`) }).click()
    await expect(lista.getByRole('listitem').first()).toBeVisible()
    for (const texto of await lista.getByRole('listitem').allInnerTexts()) expect(texto).toContain(bandeja.sinAsignar)
  })

  test('al abrir por enlace una conversación ajena ve "No tienes acceso"', async ({ page }) => {
    const ajena = await conversacionSeed(3) // es de la segunda agente
    await page.goto(`/conversaciones/${ajena.id}`)
    await expect(page.getByText(bandeja.sinAcceso)).toBeVisible()
    await expect(page.locator('[data-direccion]')).toHaveCount(0)
    await expect(page.getByText(ajena.contacto.nombre)).toHaveCount(0)
  })

  test('no entra a Canales, Equipo, Respuestas rápidas ni Primeros pasos, y no exporta', async ({ page }) => {
    for (const ruta of ['/canales', '/equipo', '/respuestas-rapidas', '/primeros-pasos']) {
      await page.goto(ruta)
      await expect(page.getByText(SIN_ACCESO), ruta).toBeVisible()
    }
    await page.goto('/reportes')
    await expect(page.getByText(config.textos.reportes.soloTuyos)).toBeVisible()
    await expect(page.locator('main .animate-pulse')).toHaveCount(0)
    await expect(page.getByRole('button', { name: config.textos.reportes.exportar })).toHaveCount(0)
    // Solo aparece su propia fila en el reporte por agente
    await expect(page.getByRole('cell', { name: 'Andrés Agente' }).first()).toBeVisible()
    await expect(page.getByRole('cell', { name: 'Sofía Agente' })).toHaveCount(0)
    await page.goto('/configuracion')
    await expect(page.getByText(SOLO_CON_PERMISO)).toBeVisible()
  })
})

test.describe('Otro negocio', () => {
  test.use({ storageState: sesion('otro') })

  test('solo ve los datos de su propio negocio', async ({ page }) => {
    await page.goto('/')
    await expect(page.locator('main .animate-pulse')).toHaveCount(0)
    await expect(page.getByText('Camila Torres')).toHaveCount(0) // es del "Negocio de ejemplo"
    const ajena = await conversacionSeed(1)
    await page.goto(`/conversaciones/${ajena.id}`)
    await expect(page.getByText(bandeja.sinAcceso)).toBeVisible()
  })
})

test('una contraseña incorrecta muestra un aviso claro', async ({ page, consola }) => {
  consola.permitir(/400|Bad Request|invalid_credentials/)
  await page.goto('/login')
  await page.getByPlaceholder('Correo electrónico').first().fill(USUARIOS.dueno)
  const clave = page.getByPlaceholder('Contraseña', { exact: true })
  await clave.fill('una-clave-equivocada')
  await clave.press('Enter')
  await expect(page.getByText('Correo o contraseña incorrectos.')).toBeVisible()
  await expect(page).toHaveURL(/\/login$/)
})
