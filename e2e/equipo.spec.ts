import { config } from '../src/config'
import { expect, sesion, test, USUARIOS } from './ayuda'

/**
 * Invitaciones del equipo: el Dueño invita a alguien que ya tiene cuenta, a esa
 * persona le llega el aviso en la campana y en la Bandeja, y responde.
 * Necesita las funciones del servidor: `npx supabase functions serve --env-file pruebas/funciones.env`.
 */
const equipo = config.textos.equipo

test.use({ storageState: sesion('dueno') })

test('invitar a alguien con cuenta: le llega el aviso y puede rechazarla', async ({ page, browser, request }) => {
  process.loadEnvFile('.env')
  const sonda = await request.post(`${process.env.VITE_SUPABASE_URL}/functions/v1/invitar-miembro`, { data: {} }).catch(() => null)
  test.skip(!sonda || sonda.status() === 404 || sonda.status() >= 500, 'Las funciones no están encendidas: corre `npx supabase functions serve --env-file pruebas/funciones.env`')

  const invitado = USUARIOS.otro
  await page.goto('/equipo')
  await expect(page.getByRole('heading', { name: equipo.tituloPersonas, exact: true })).toBeVisible()

  // Si quedó una invitación de una corrida anterior, la cancelamos
  const pendiente = page.getByRole('listitem').filter({ hasText: invitado })
  if (await pendiente.getByRole('button', { name: 'Cancelar' }).isVisible()) {
    await pendiente.getByRole('button', { name: 'Cancelar' }).click()
    await expect(pendiente).toHaveCount(0)
  }

  // 1) El Dueño invita como Agente
  await page.getByPlaceholder('persona@correo.com').fill(invitado)
  await page.getByRole('button', { name: equipo.botonInvitar }).click()
  await expect(page.getByText(`Invitación enviada a ${invitado}`)).toBeVisible()
  await expect(page.getByText(equipo.tituloInvitaciones)).toBeVisible()
  await expect(page.getByRole('listitem').filter({ hasText: invitado })).toBeVisible()

  // 2) A la persona invitada le llega el aviso y la invitación en su Bandeja
  const contexto = await browser.newContext({ storageState: sesion('otro'), baseURL: 'http://localhost:5173', viewport: { width: 1280, height: 800 } })
  try {
    const otra = await contexto.newPage()
    const errores: string[] = []
    otra.on('console', (m) => m.type() === 'error' && errores.push(m.text()))
    await otra.goto('/')
    await expect(otra.getByText(/te invitó como Agente/)).toBeVisible()
    await otra.getByRole('button', { name: /^Notificaciones/ }).click()
    await expect(otra.getByText(/te invitó a unirte como Agente/).first()).toBeVisible()
    await otra.keyboard.press('Escape')

    // 3) La rechaza: desaparece de su Bandeja
    await otra.getByRole('button', { name: 'Rechazar' }).click()
    await expect(otra.getByText(/te invitó como Agente/)).toHaveCount(0)
    expect(errores).toEqual([])
  } finally {
    await contexto.close()
  }

  // 4) Y ya no figura como pendiente para el Dueño
  await page.reload()
  await expect(page.getByRole('heading', { name: equipo.tituloPersonas, exact: true })).toBeVisible()
  await expect(page.getByRole('listitem').filter({ hasText: invitado })).toHaveCount(0)
})
