import { execSync } from 'node:child_process'
import type { Server } from 'node:http'
import type { TestProject } from 'vitest/node'
import { loadEnv } from 'vite'
import { encender } from './zernio-falso'

/**
 * Se ejecuta una vez antes de todas las pruebas:
 *  1) enciende el "Zernio falso";
 *  2) lee la llave de servicio del Supabase LOCAL (para preparar y revisar datos);
 *  3) revisa que las funciones del servidor estén corriendo con los valores de prueba.
 */
let servidor: Server | undefined

declare module 'vitest' {
  export interface ProvidedContext {
    url: string
    llavePublica: string
    llaveServicio: string
  }
}

export default async function preparar(proyecto: TestProject) {
  const env = loadEnv('test', process.cwd(), 'VITE_')
  const url = env.VITE_SUPABASE_URL
  const llavePublica = env.VITE_SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_ANON_KEY
  if (!url || !llavePublica) throw new Error('Falta el archivo .env con los datos de `npx supabase status` (ver README).')
  if (!/127\.0\.0\.1|localhost/.test(url)) {
    throw new Error('Las pruebas solo corren contra Supabase LOCAL (crean y borran datos). Revisa VITE_SUPABASE_URL en .env')
  }

  let llaveServicio = ''
  try {
    const estado = JSON.parse(execSync('npx supabase status -o json', { stdio: ['ignore', 'pipe', 'ignore'] }).toString())
    llaveServicio = estado.SERVICE_ROLE_KEY ?? estado.SECRET_KEY ?? ''
  } catch {
    /* se explica abajo */
  }
  if (!llaveServicio) throw new Error('Supabase local no responde. Ejecuta `npx supabase start` y vuelve a intentar.')

  servidor = await encender()

  const respuesta = await fetch(`${url}/functions/v1/zernio-respaldo`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-cron-secret': 'cron-de-prueba' },
    body: JSON.stringify({ negocio_id: '00000000-0000-0000-0000-000000000000' }),
  }).catch(() => null)
  if (!respuesta || respuesta.status !== 200) {
    servidor.close()
    throw new Error(
      'Las funciones del servidor no están corriendo con los valores de prueba. En otra terminal ejecuta:\n' +
        '  npx supabase functions serve --env-file pruebas/funciones.env',
    )
  }

  proyecto.provide('url', url)
  proyecto.provide('llavePublica', llavePublica)
  proyecto.provide('llaveServicio', llaveServicio)

  return () => {
    servidor?.close()
  }
}
