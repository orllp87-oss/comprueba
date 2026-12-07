import { createHmac, randomUUID } from 'node:crypto'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { inject } from 'vitest'
import { PUERTO } from './zernio-falso'

/**
 * Ayudas para las pruebas de integración.
 * Se conectan al Supabase LOCAL con los usuarios de ejemplo de supabase/seed.sql.
 * Antes de correrlas:
 *   npx supabase start && npx supabase db reset
 *   npx supabase functions serve --env-file pruebas/funciones.env   (en otra terminal)
 */

export const URL_SUPABASE = inject('url')
const LLAVE = inject('llavePublica')
const LLAVE_SERVICIO = inject('llaveServicio')

export const CLAVE = 'Demo-1234'
export const SECRETO_WEBHOOK = 'secreto-de-prueba'
export const SECRETO_CRON = 'cron-de-prueba'
export const USUARIOS = {
  dueno: 'dueno@ejemplo.test',
  agente1: 'agente1@ejemplo.test',
  agente2: 'agente2@ejemplo.test',
  otro: 'otro@ejemplo.test',
} as const

const opciones = { auth: { persistSession: false, autoRefreshToken: false } }

/** Cliente con la llave de servicio: se salta el RLS. Solo para preparar y revisar datos. */
export const admin: SupabaseClient = createClient(URL_SUPABASE, LLAVE_SERVICIO, opciones)

/** Cliente sin sesión. */
export const anonimo = () => createClient(URL_SUPABASE, LLAVE, opciones)

export type Sesion = { db: SupabaseClient; usuarioId: string; negocioId: string; token: string }

/** Inicia sesión con un usuario de ejemplo y devuelve su cliente y su negocio. */
export async function entrar(email: string): Promise<Sesion> {
  const db = anonimo()
  const { data, error } = await db.auth.signInWithPassword({ email, password: CLAVE })
  if (error || !data.session) {
    throw new Error(`No se pudo entrar como ${email}. ¿Corriste "npx supabase db reset"? (${error?.message})`)
  }
  const negocios = await db.rpc('mis_negocios')
  if (negocios.error || !negocios.data?.length) throw new Error(`${email} no tiene negocio (${negocios.error?.message ?? 'sin datos'})`)
  return { db, usuarioId: data.user.id, negocioId: (negocios.data as { id: string }[])[0].id, token: data.session.access_token }
}

/** Llama a una función del servidor con la sesión de un usuario. */
export async function funcion(sesion: Sesion, nombre: string, cuerpo: Record<string, unknown>) {
  const respuesta = await fetch(`${URL_SUPABASE}/functions/v1/${nombre}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: LLAVE, Authorization: `Bearer ${sesion.token}` },
    body: JSON.stringify(cuerpo),
  })
  return { estado: respuesta.status, cuerpo: await respuesta.json().catch(() => null) }
}

// ---------------------------------------------------------------
// Webhook de Zernio
// ---------------------------------------------------------------

/** Firma como lo hace Zernio: HMAC-SHA256 en hexadecimal del cuerpo crudo. */
export const firmar = (cuerpo: string, secreto = SECRETO_WEBHOOK) => createHmac('sha256', secreto).update(cuerpo).digest('hex')

/** Envía un evento al webhook. `firma` permite probar una firma inválida. */
export async function webhook(evento: Record<string, unknown>, firma?: string) {
  const cuerpo = JSON.stringify(evento)
  const respuesta = await fetch(`${URL_SUPABASE}/functions/v1/zernio-webhook`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': 'Zernio-Webhooks/1.0',
      'X-Zernio-Event': String(evento.event ?? ''),
      'X-Zernio-Event-Id': String(evento.id ?? ''),
      'X-Zernio-Signature': firma ?? firmar(cuerpo),
    },
    body: cuerpo,
  })
  return { estado: respuesta.status, cuerpo: await respuesta.json().catch(() => null) }
}

export const unico = (prefijo: string) => `${prefijo}-${randomUUID().slice(0, 8)}`

/** Datos de una conversación de prueba en un canal real (no demo) de WhatsApp. */
export type Escenario = { negocioId: string; cuenta: string; conversacion: string; telefono: string; nombre: string }

export function escenarioNuevo(negocioId: string, cuenta: string): Escenario {
  const telefono = `5939${String(Date.now()).slice(-6)}${Math.floor(Math.random() * 90 + 10)}`
  return { negocioId, cuenta, conversacion: unico('conv'), telefono, nombre: `Cliente ${unico('prueba')}` }
}

/** Sobre común de los eventos de Zernio (id, perfiles con externalId, cuenta, conversación). */
function sobre(e: Escenario, evento: string, id = unico('evt')) {
  return {
    id,
    event: evento,
    timestamp: new Date().toISOString(),
    profiles: [{ id: `perfil-${e.negocioId}`, externalId: e.negocioId }],
    account: { id: e.cuenta, accountId: e.cuenta, profileId: `perfil-${e.negocioId}`, platform: 'whatsapp', username: '593900000000', displayName: 'WhatsApp de prueba' },
    conversation: {
      id: `interno-${e.conversacion}`, platformConversationId: e.conversacion,
      participantId: e.telefono, participantName: e.nombre, status: 'active',
    },
  }
}

/** Evento message.received (mensaje del cliente). */
export function eventoRecibido(e: Escenario, texto: string | null, extra: { id?: string; mensajeId?: string; adjuntos?: unknown[]; fecha?: string } = {}) {
  const mensajeId = extra.mensajeId ?? unico('wamid')
  return {
    ...sobre(e, 'message.received', extra.id),
    message: {
      id: `interno-${mensajeId}`, conversationId: `interno-${e.conversacion}`, platform: 'whatsapp', platformMessageId: mensajeId,
      direction: 'incoming', text: texto, attachments: extra.adjuntos ?? [],
      sender: { id: e.telefono, name: e.nombre, phoneNumber: `+${e.telefono}` },
      sentAt: extra.fecha ?? new Date().toISOString(), isRead: false, sentVia: null,
    },
  }
}

/** Eventos del mensaje del negocio: message.sent, .delivered, .read y .failed. */
export function eventoSaliente(e: Escenario, tipo: 'sent' | 'delivered' | 'read' | 'failed', mensajeId: string, texto: string, error?: Record<string, unknown>) {
  return {
    ...sobre(e, `message.${tipo}`),
    message: {
      id: `interno-${mensajeId}`, conversationId: `interno-${e.conversacion}`, platform: 'whatsapp', platformMessageId: mensajeId,
      direction: 'outgoing', text: texto, attachments: [], sender: { id: e.cuenta, name: 'WhatsApp de prueba' },
      sentAt: new Date().toISOString(), isRead: false,
    },
    ...(tipo === 'sent' ? {} : { statusAt: new Date().toISOString(), error: error ?? null }),
  }
}

/** Conversación (con su contacto) que creó un escenario. */
export async function conversacionDe(e: Escenario) {
  const { data } = await admin
    .from('conversaciones')
    .select('*, contacto:contactos(*), canal:canales!inner(zernio_account_id)')
    .eq('zernio_conversation_id', e.conversacion)
    .eq('canal.zernio_account_id', e.cuenta)
    .maybeSingle()
  return data
}

export async function mensajesDe(conversacionId: number) {
  const { data } = await admin.from('mensajes').select('*').eq('conversacion_id', conversacionId).order('id')
  return data ?? []
}

/** Borra todo lo que creó una cuenta de prueba (canal, conversaciones, mensajes y contactos). */
export async function limpiar(cuenta: string) {
  const { data: canal } = await admin.from('canales').select('id, negocio_id').eq('zernio_account_id', cuenta).maybeSingle()
  if (!canal) return
  const { data: conversaciones } = await admin.from('conversaciones').select('contacto_id').eq('canal_id', canal.id)
  await admin.from('canales').delete().eq('id', canal.id)
  const contactos = [...new Set((conversaciones ?? []).map((c) => c.contacto_id))]
  if (contactos.length) await admin.from('contactos').delete().in('id', contactos)
  await admin.from('notificaciones').delete().eq('negocio_id', canal.negocio_id).like('enlace', '/conversaciones/%').gt('creado_en', new Date(Date.now() - 3600_000).toISOString())
}

// ---------------------------------------------------------------
// Zernio falso
// ---------------------------------------------------------------
const CONTROL = `http://127.0.0.1:${PUERTO}/__control`

export const zernioFalso = {
  reiniciar: () => fetch(`${CONTROL}/reiniciar`, { method: 'POST' }),
  preparar: (datos: Record<string, unknown>) =>
    fetch(`${CONTROL}/preparar`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(datos) }),
  // deno-lint-ignore no-explicit-any
  estado: async (): Promise<any> => (await fetch(`${CONTROL}/estado`)).json(),
  /** Hace que la "IA falsa" responda con error (o vuelva a funcionar). */
  iaFalla: (falla: boolean) =>
    fetch(`${CONTROL}/ia-falla`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ falla }) }),
  /** Texto con el que responde la "IA falsa" (null = el de siempre). */
  iaRespuesta: (texto: string | null) =>
    fetch(`${CONTROL}/ia-respuesta`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ texto }) }),
  /** Plantillas de WhatsApp que devuelve el Zernio falso. */
  plantillas: (plantillas: unknown[]) =>
    fetch(`${CONTROL}/plantillas`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ plantillas }) }),
}

/** Espera hasta que `condicion` devuelva algo (para lo que pasa en segundo plano). */
export async function esperar<T>(condicion: () => Promise<T | null | undefined | false>, ms = 10_000): Promise<T> {
  const fin = Date.now() + ms
  for (;;) {
    const valor = await condicion()
    if (valor) return valor
    if (Date.now() > fin) throw new Error('Se agotó el tiempo de espera')
    await new Promise((listo) => setTimeout(listo, 200))
  }
}
