import { config } from '../src/config'
import { expect, sesion, test, USUARIOS } from './ayuda'

/**
 * Qué ve y qué puede hacer cada rol (la pantalla oculta lo que no le toca;
 * la seguridad real está en la base de datos, con RLS).
 */
const menu = config.textos.menu
const equipo = config.textos.equipo
const SOLO_CON_PERMISO = 'Solo quien tiene permiso puede cambiarlo.'

test.describe('Dueño', () => {
  test.use({ storageState: sesion('dueno') })

  test('ve todo el menú, exporta a Excel y PDF, invita y edita el negocio', async ({ page }) => {
    await page.goto('/')
    const navegacion = page.getByRole('navigation')
    for (const opcion of [menu.panel, menu.asistente, menu.equipo, menu.configuracion]) {
      await expect(navegacion.getByRole('link', { name: opcion, exact: true })).toBeVisible()
    }

    // Exportar con la marca de la app
    const [excel] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Excel' }).first().click()])
    expect(excel.suggestedFilename()).toMatch(/\.xlsx$/)
    const [pdf] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'PDF' }).first().click()])
    expect(pdf.suggestedFilename()).toMatch(/\.pdf$/)

    await page.goto('/equipo')
    await expect(page.getByText(equipo.tituloInvitar)).toBeVisible()
    await page.goto('/configuracion')
    await expect(page.getByText(SOLO_CON_PERMISO)).toHaveCount(0)
  })
})

test.describe('Administrador', () => {
  test.use({ storageState: sesion('admin') })

  test('gestiona el equipo y exporta, pero no cambia los datos del negocio', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('button', { name: 'Excel' }).first()).toBeVisible()
    await page.goto('/equipo')
    await expect(page.getByText(equipo.tituloInvitar)).toBeVisible()
    // Puede desactivar a un Miembro…
    const miembro = page.getByRole('listitem').filter({ hasText: USUARIOS.miembro })
    await expect(miembro.getByRole('button', { name: 'Desactivar' })).toBeVisible()
    // …pero no tocar a un Dueño
    const dueno = page.getByRole('listitem').filter({ hasText: USUARIOS.dueno })
    await expect(dueno.getByRole('button', { name: 'Desactivar' })).toHaveCount(0)
    await page.goto('/configuracion')
    await expect(page.getByText(SOLO_CON_PERMISO)).toBeVisible()
  })
})

test.describe('Miembro', () => {
  test.use({ storageState: sesion('miembro') })

  test('consulta, pero no invita, no exporta ni cambia el negocio', async ({ page }) => {
    await page.goto('/')
    await expect(page.locator('main h1').first()).toBeVisible()
    await expect(page.getByRole('button', { name: 'Excel' })).toHaveCount(0)
    await page.goto('/equipo')
    await expect(page.getByRole('heading', { name: equipo.tituloPersonas, exact: true })).toBeVisible()
    await expect(page.getByText(equipo.tituloInvitar)).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Desactivar' })).toHaveCount(0)
    await page.goto('/configuracion')
    await expect(page.getByText(SOLO_CON_PERMISO)).toBeVisible()
  })
})

test.describe('Otro negocio', () => {
  test.use({ storageState: sesion('otro') })

  test('solo ve los datos de su propio negocio', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByText('Corte de cabello')).toBeVisible()
    await expect(page.getByText('Plan Pro mensual')).toHaveCount(0) // es del "Negocio de ejemplo"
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
