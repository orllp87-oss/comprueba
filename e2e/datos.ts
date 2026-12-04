import { execSync } from 'node:child_process'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { CLAVE_DEMO, USUARIOS, type Rol } from './ayuda'

/**
 * Acceso directo a los datos del Supabase LOCAL para las pruebas en el navegador:
 * preparar un caso (simular un mensaje), revisar el resultado y dejar los datos
 * de ejemplo como estaban.
 */
process.loadEnvFile('.env')
const URL_SUPABASE = process.env.VITE_SUPABASE_URL!
const LLAVE = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_ANON_KEY || ''
const opciones = { auth: { persistSession: false, autoRefreshToken: false } }

let servicio: SupabaseClient | undefined

/** Cliente con la llave de servicio (se salta el RLS). Solo existe en local. */
export function admin(): SupabaseClient {
  if (!servicio) {
    const estado = JSON.parse(execSync('npx supabase status -o json', { stdio: ['ignore', 'pipe', 'ignore'] }).toString())
    servicio = createClient(URL_SUPABASE, estado.SERVICE_ROLE_KEY, opciones)
  }
  return servicio
}

/** Cliente con la sesión de un usuario de ejemplo, y su negocio. */
export async function como(rol: Rol) {
  const db = createClient(URL_SUPABASE, LLAVE, opciones)
  const { data, error } = await db.auth.signInWithPassword({ email: USUARIOS[rol], password: CLAVE_DEMO })
  if (error) throw new Error(`No se pudo entrar como ${rol}: ${error.message}`)
  const { data: negocios } = await db.rpc('mis_negocios')
  return { db, usuarioId: data.user!.id, negocioId: (negocios as { id: string }[])[0].id }
}

/** Conversación de los datos de ejemplo por su número (1 a 25). */
export async function conversacionSeed(numero: number) {
  const { data } = await admin()
    .from('conversaciones')
    .select('id, contacto_id, agente_id, estado, plataforma, contacto:contactos(nombre)')
    .eq('zernio_conversation_id', `demo-conv-seed-${numero}`)
    .single()
  return data as unknown as { id: number; contacto_id: number; agente_id: string | null; estado: string; plataforma: string; contacto: { nombre: string } }
}

/** Simula un mensaje de un cliente nuevo en un canal de demostración. Devuelve el id de la conversación. */
export async function simularMensaje(texto: string): Promise<number> {
  const dueno = await como('dueno')
  const { data, error } = await dueno.db.rpc('simular_mensaje_demo', { p_negocio: dueno.negocioId, p_texto: texto })
  if (error) throw new Error(error.message)
  return data as number
}

/** Borra las conversaciones simuladas por las pruebas (las de ejemplo se quedan) y sus avisos. */
export async function limpiarSimuladas() {
  const { data } = await admin()
    .from('conversaciones')
    .select('id, contacto_id')
    .like('zernio_conversation_id', 'demo-conv-%')
    .not('zernio_conversation_id', 'like', 'demo-conv-seed-%')
    .not('zernio_conversation_id', 'like', 'demo-conv-otro-%')
  const filas = data ?? []
  if (filas.length === 0) return
  await admin().from('conversaciones').delete().in('id', filas.map((f) => f.id))
  await admin().from('contactos').delete().in('id', filas.map((f) => f.contacto_id))
  await admin().from('notificaciones').delete().in('enlace', filas.map((f) => `/conversaciones/${f.id}`))
}
