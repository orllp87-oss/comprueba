import { test as preparar } from '@playwright/test'
import { entrar, sesion, USUARIOS, type Rol } from './ayuda'

/** Inicia sesión una vez por rol y guarda la sesión para las demás pruebas. */
for (const [rol, email] of Object.entries(USUARIOS)) {
  preparar(`iniciar sesión como ${rol}`, async ({ page }) => {
    await entrar(page, email)
    await page.context().storageState({ path: sesion(rol as Rol) })
  })
}
