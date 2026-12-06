import { FunctionsHttpError, type PostgrestError } from '@supabase/supabase-js'
import { supabase } from './supabase'
import type {
  Agente, AjustesIA, Canal, Contacto, Conversacion, DatosGuia, EstadoZernio, Etapa, FilaReporteAgentes,
  FilaReporteConversaciones, Identidad, Mensaje, Oportunidad, ReporteOportunidades, RespuestaRapida,
} from './tipos'

/**
 * Datos del CRM: conversaciones, mensajes, contactos, oportunidades,
 * respuestas rápidas, canales, reportes y guía de inicio.
 *
 * Las reglas (quién puede ver o cambiar cada cosa) se validan en la base de
 * datos (supabase/migrations). Zernio y la IA se llaman SIEMPRE a través de
 * funciones del servidor: sus llaves nunca llegan al navegador.
 */

// ---------------------------------------------------------------
// Errores
// ---------------------------------------------------------------

/** Mensajes para las reglas de las oportunidades (restricciones de la base de datos). */
const REGLAS: Record<string, string> = {
  oportunidades_proxima_accion: 'Escribe la próxima acción: es obligatoria.',
  oportunidades_ganada_con_monto: 'Para marcarla como Ganada escribe el monto final.',
  oportunidades_perdida_con_motivo: 'Para marcarla como Perdida escribe el motivo.',
  oportunidades_titulo: 'Escribe un título de 1 a 160 caracteres.',
  oportunidades_montos: 'Los montos no pueden ser negativos.',
}

function mensajeDeError(error: PostgrestError) {
  // Los errores que lanzan nuestras funciones SQL ya vienen en español (código P0001 o 42501).
  if (error.code === 'P0001') return error.message
  if (error.code === '42501') return error.message.startsWith('No ') || error.message.startsWith('Solo ') ? error.message : 'No tienes permiso para hacer esto.'
  if (error.code === '23514') {
    const regla = Object.keys(REGLAS).find((r) => error.message.includes(r))
    if (regla) return REGLAS[regla]
  }
  return 'Ocurrió un error. Inténtalo de nuevo.'
}

function revisar(error: PostgrestError | null) {
  if (error) throw new Error(mensajeDeError(error))
}

/** Error de una función del servidor, con su código (ej: 'ventana_cerrada'). */
export class ErrorDeFuncion extends Error {
  codigo: string | null
  constructor(mensaje: string, codigo: string | null = null) {
    super(mensaje)
    this.codigo = codigo
  }
}

/** Llama a una función del servidor (supabase/functions) y devuelve su respuesta. */
async function funcion<T>(nombre: string, cuerpo: Record<string, unknown>, porDefecto: string): Promise<T> {
  const { data, error } = await supabase.functions.invoke<T>(nombre, { body: cuerpo })
  if (error) {
    if (error instanceof FunctionsHttpError) {
      const respuesta: Response = error.context
      const datos = await respuesta.json().catch(() => null)
      throw new ErrorDeFuncion(typeof datos?.error === 'string' ? datos.error : porDefecto, datos?.codigo ?? null)
    }
    throw new ErrorDeFuncion('No se pudo conectar con el servidor. Revisa tu conexión y vuelve a intentar.', 'sin_conexion')
  }
  return data as T
}

// ---------------------------------------------------------------
// Conversaciones
// ---------------------------------------------------------------

const CAMPOS_CONVERSACION = '*, contacto:contactos(id, nombre, telefono)'

/** Conversaciones abiertas (todas las que la persona puede ver) y las últimas cerradas. */
export async function listarConversaciones(negocioId: string): Promise<Conversacion[]> {
  const [abiertas, cerradas] = await Promise.all([
    supabase
      .from('conversaciones').select(CAMPOS_CONVERSACION).eq('negocio_id', negocioId).eq('estado', 'abierta')
      .order('ultimo_mensaje_en', { ascending: false, nullsFirst: false }).limit(500),
    supabase
      .from('conversaciones').select(CAMPOS_CONVERSACION).eq('negocio_id', negocioId).eq('estado', 'cerrada')
      .order('ultimo_mensaje_en', { ascending: false, nullsFirst: false }).limit(100),
  ])
  revisar(abiertas.error)
  revisar(cerradas.error)
  return [...(abiertas.data ?? []), ...(cerradas.data ?? [])] as Conversacion[]
}

/** Una conversación. Devuelve null si no existe o la persona no la puede ver (RLS). */
export async function leerConversacion(id: number): Promise<Conversacion | null> {
  const { data, error } = await supabase.from('conversaciones').select(CAMPOS_CONVERSACION).eq('id', id).maybeSingle()
  revisar(error)
  return (data as Conversacion | null) ?? null
}

/** Ids de conversaciones con algún mensaje que contiene el texto buscado. */
export async function buscarEnMensajes(negocioId: string, texto: string): Promise<number[]> {
  // % y _ son comodines en la búsqueda: se buscan como letras normales
  const patron = `%${texto.replace(/[\\%_]/g, (c) => `\\${c}`)}%`
  const { data, error } = await supabase
    .from('mensajes').select('conversacion_id').eq('negocio_id', negocioId).ilike('texto', patron)
    .order('creado_en', { ascending: false }).limit(200)
  revisar(error)
  return [...new Set((data ?? []).map((m) => m.conversacion_id as number))]
}

export async function listarAgentes(negocioId: string): Promise<Agente[]> {
  const { data, error } = await supabase.rpc('agentes_del_negocio', { p_negocio: negocioId })
  revisar(error)
  return (data ?? []) as Agente[]
}

export async function tomarConversacion(id: number) {
  revisar((await supabase.rpc('tomar_conversacion', { p_conversacion: id })).error)
}

export async function asignarConversacion(id: number, agenteId: string | null) {
  revisar((await supabase.rpc('asignar_conversacion', { p_conversacion: id, p_agente: agenteId })).error)
}

export async function cerrarConversacion(id: number) {
  revisar((await supabase.rpc('cerrar_conversacion', { p_conversacion: id })).error)
}

export async function reabrirConversacion(id: number) {
  revisar((await supabase.rpc('reabrir_conversacion', { p_conversacion: id })).error)
}

/** Marca la conversación como leída en el CRM y en Zernio. */
export async function marcarLeida(id: number) {
  await funcion('zernio-enviar', { accion: 'leida', conversacion_id: id }, 'No se pudo marcar como leída.')
}

// ---------------------------------------------------------------
// Mensajes
// ---------------------------------------------------------------

const CAMPOS_MENSAJE = 'id, conversacion_id, direccion, texto, adjuntos, estado, autor_id, es_ia, idempotency_key, error, creado_en'

/** Los últimos 300 mensajes de una conversación, del más antiguo al más nuevo. */
export async function listarMensajes(conversacionId: number): Promise<Mensaje[]> {
  const { data, error } = await supabase
    .from('mensajes').select(CAMPOS_MENSAJE).eq('conversacion_id', conversacionId)
    .order('creado_en', { ascending: false }).order('id', { ascending: false }).limit(300)
  revisar(error)
  return ((data ?? []) as Mensaje[]).reverse()
}

/**
 * Envía un mensaje de texto. `clave` identifica el envío: si la misma petición
 * llega dos veces (doble clic, reintento de red), el mensaje sale una sola vez.
 */
export async function enviarMensaje(conversacionId: number, texto: string, clave: string): Promise<Mensaje> {
  const { mensaje } = await funcion<{ mensaje: Mensaje }>(
    'zernio-enviar', { accion: 'enviar', conversacion_id: conversacionId, texto, clave }, 'No se pudo enviar el mensaje.',
  )
  return mensaje
}

export async function reintentarMensaje(mensajeId: number): Promise<Mensaje> {
  const { mensaje } = await funcion<{ mensaje: Mensaje }>(
    'zernio-enviar', { accion: 'reintentar', mensaje_id: mensajeId }, 'No se pudo reintentar el envío.',
  )
  return mensaje
}

/** Descarga un adjunto entrante a través del servidor y devuelve una dirección temporal para mostrarlo. */
export async function abrirAdjunto(mensajeId: number, indice: number): Promise<string> {
  const { data, error } = await supabase.functions.invoke('zernio-adjunto', { body: { mensaje_id: mensajeId, indice } })
  if (error || !(data instanceof Blob)) throw new Error('No se pudo abrir el archivo.')
  return URL.createObjectURL(data)
}

// ---------------------------------------------------------------
// IA que responde sola a los clientes
// ---------------------------------------------------------------

/** Ajustes de la IA del negocio. Si nunca se guardaron, está apagada. */
export async function leerAjustesIA(negocioId: string): Promise<AjustesIA> {
  const { data, error } = await supabase
    .from('ajustes_ia').select('activa, instrucciones, ultimo_error, ultimo_error_en').eq('negocio_id', negocioId).maybeSingle()
  revisar(error)
  return (data as AjustesIA | null) ?? { activa: false, instrucciones: '', ultimo_error: null, ultimo_error_en: null }
}

export async function guardarAjustesIA(negocioId: string, activa: boolean, instrucciones: string) {
  const { error } = await supabase
    .from('ajustes_ia')
    .upsert({ negocio_id: negocioId, activa, instrucciones: instrucciones.trim(), actualizado_en: new Date().toISOString() })
  revisar(error)
}

/** Detiene (o reactiva) la IA en una conversación. Al detenerla queda a cargo de quien lo pide. */
export async function pausarIA(conversacionId: number, pausar: boolean) {
  revisar((await supabase.rpc('pausar_ia', { p_conversacion: conversacionId, p_pausar: pausar })).error)
}

// ---------------------------------------------------------------
// IA para el equipo (siempre con revisión humana)
// ---------------------------------------------------------------

/** Respuesta sugerida por la IA. Se pone en la caja de texto: nunca se envía sola. */
export async function sugerirRespuesta(conversacionId: number): Promise<string> {
  const { texto } = await funcion<{ texto: string }>(
    'ia-conversacion', { accion: 'sugerir', conversacion_id: conversacionId }, 'La IA no pudo responder. Puedes seguir escribiendo a mano.',
  )
  return texto
}

/** Resumen en 3 líneas: qué quiere el cliente, qué se le ofreció y qué falta. */
export async function resumirConversacion(conversacionId: number): Promise<string> {
  const { texto } = await funcion<{ texto: string }>(
    'ia-conversacion', { accion: 'resumir', conversacion_id: conversacionId }, 'La IA no pudo resumir la conversación.',
  )
  return texto
}

// ---------------------------------------------------------------
// Contactos
// ---------------------------------------------------------------

export type ContactoConCanales = Contacto & { identidades: Pick<Identidad, 'plataforma'>[] }

export async function listarContactos(negocioId: string): Promise<ContactoConCanales[]> {
  const { data, error } = await supabase
    .from('contactos').select('*, identidades:contacto_identidades(plataforma)').eq('negocio_id', negocioId)
    .order('nombre').limit(2000)
  revisar(error)
  return (data ?? []) as ContactoConCanales[]
}

export type FichaDeContacto = {
  contacto: Contacto
  identidades: Identidad[]
  conversaciones: Conversacion[]
  oportunidades: Oportunidad[]
}

/** Todo lo de un contacto. Devuelve null si no existe o la persona no lo puede ver. */
export async function leerFichaContacto(id: number): Promise<FichaDeContacto | null> {
  const [contacto, identidades, conversaciones, oportunidades] = await Promise.all([
    supabase.from('contactos').select('*').eq('id', id).maybeSingle(),
    supabase.from('contacto_identidades').select('*').eq('contacto_id', id).order('plataforma'),
    supabase.from('conversaciones').select(CAMPOS_CONVERSACION).eq('contacto_id', id).order('ultimo_mensaje_en', { ascending: false, nullsFirst: false }),
    supabase.from('oportunidades').select('*').eq('contacto_id', id).order('creado_en', { ascending: false }),
  ])
  revisar(contacto.error)
  if (!contacto.data) return null
  return {
    contacto: contacto.data as Contacto,
    identidades: (identidades.data ?? []) as Identidad[],
    conversaciones: (conversaciones.data ?? []) as Conversacion[],
    oportunidades: (oportunidades.data ?? []) as Oportunidad[],
  }
}

export async function identidadesDeContacto(contactoId: number): Promise<Identidad[]> {
  const { data, error } = await supabase.from('contacto_identidades').select('*').eq('contacto_id', contactoId).order('plataforma')
  revisar(error)
  return (data ?? []) as Identidad[]
}

export async function leerContacto(id: number): Promise<Contacto | null> {
  const { data, error } = await supabase.from('contactos').select('*').eq('id', id).maybeSingle()
  revisar(error)
  return (data as Contacto | null) ?? null
}

export async function guardarContacto(id: number, datos: Pick<Contacto, 'nombre' | 'telefono' | 'email' | 'notas'>): Promise<Contacto> {
  const limpio = (valor: string | null) => (valor && valor.trim() ? valor.trim() : null)
  const { data, error } = await supabase
    .from('contactos')
    .update({ nombre: datos.nombre.trim(), telefono: limpio(datos.telefono), email: limpio(datos.email), notas: limpio(datos.notas) })
    .eq('id', id).select('*')
  revisar(error)
  if (!data?.length) throw new Error('No tienes permiso para editar este contacto.')
  return data[0] as Contacto
}

// ---------------------------------------------------------------
// Oportunidades
// ---------------------------------------------------------------

export async function listarOportunidades(negocioId: string): Promise<Oportunidad[]> {
  const { data, error } = await supabase
    .from('oportunidades').select('*, contacto:contactos(id, nombre)').eq('negocio_id', negocioId)
    .order('creado_en', { ascending: false }).limit(1000)
  revisar(error)
  return (data ?? []) as Oportunidad[]
}

/** Oportunidades abiertas (ni ganadas ni perdidas) de un contacto. */
export async function oportunidadesAbiertas(contactoId: number): Promise<Oportunidad[]> {
  const { data, error } = await supabase
    .from('oportunidades').select('*').eq('contacto_id', contactoId).not('etapa', 'in', '(ganada,perdida)')
    .order('creado_en', { ascending: false })
  revisar(error)
  return (data ?? []) as Oportunidad[]
}

export type DatosOportunidad = {
  titulo: string
  etapa: Etapa
  monto_estimado: number
  monto_final: number | null
  motivo_perdida: string | null
  agente_id: string
  proxima_accion: string
  fecha_proxima_accion: string | null
}

export async function crearOportunidad(
  negocioId: string, contactoId: number, conversacionId: number | null, datos: DatosOportunidad,
): Promise<Oportunidad> {
  const { data, error } = await supabase
    .from('oportunidades')
    .insert({ negocio_id: negocioId, contacto_id: contactoId, conversacion_id: conversacionId, ...datos })
    .select('*').single()
  revisar(error)
  return data as Oportunidad
}

export async function guardarOportunidad(id: number, datos: DatosOportunidad): Promise<Oportunidad> {
  const { data, error } = await supabase.from('oportunidades').update(datos).eq('id', id).select('*, contacto:contactos(id, nombre)')
  revisar(error)
  if (!data?.length) throw new Error('No tienes permiso para editar esta oportunidad.')
  return data[0] as Oportunidad
}

// ---------------------------------------------------------------
// Respuestas rápidas
// ---------------------------------------------------------------

export async function listarRespuestas(negocioId: string): Promise<RespuestaRapida[]> {
  const { data, error } = await supabase.from('respuestas_rapidas').select('*').eq('negocio_id', negocioId).order('titulo')
  revisar(error)
  return (data ?? []) as RespuestaRapida[]
}

export async function guardarRespuesta(negocioId: string, id: number | null, titulo: string, texto: string) {
  const datos = { titulo: titulo.trim(), texto: texto.trim() }
  const { error } = id
    ? await supabase.from('respuestas_rapidas').update(datos).eq('id', id)
    : await supabase.from('respuestas_rapidas').insert({ negocio_id: negocioId, ...datos })
  revisar(error)
}

export async function borrarRespuesta(id: number) {
  revisar((await supabase.from('respuestas_rapidas').delete().eq('id', id)).error)
}

/** Cambia las variables {nombre} y {agente} de una respuesta rápida. */
export function aplicarVariables(texto: string, nombreContacto: string, nombreAgente: string) {
  const primerNombre = (nombre: string) => nombre.trim().split(/\s+/)[0] ?? ''
  return texto.replace(/\{nombre\}/gi, primerNombre(nombreContacto)).replace(/\{agente\}/gi, primerNombre(nombreAgente))
}

// ---------------------------------------------------------------
// Canales y Zernio (solo el Dueño)
// ---------------------------------------------------------------

export async function listarCanales(negocioId: string): Promise<Canal[]> {
  const { data, error } = await supabase.from('canales').select('*').eq('negocio_id', negocioId).order('es_demo').order('plataforma')
  revisar(error)
  return (data ?? []) as Canal[]
}

export const estadoZernio = (negocioId: string) =>
  funcion<EstadoZernio>('zernio-canales', { accion: 'estado', negocio_id: negocioId }, 'No se pudo consultar el estado de Zernio.')

export const sincronizarCanales = (negocioId: string) =>
  funcion<{ ok: boolean }>('zernio-canales', { accion: 'sincronizar', negocio_id: negocioId }, 'No se pudieron traer las cuentas de Zernio.')

/** Datos para conectar Telegram: un código que se envía al bot de Zernio. */
export type CodigoTelegram = { codigo: string; bot: string | null; minutos: number; instrucciones: string[] }

/**
 * Empieza a conectar una cuenta nueva. Devuelve el enlace oficial de Zernio
 * (`url`) o, para Telegram, el código que hay que enviarle al bot (`telegram`).
 */
export function iniciarConexion(negocioId: string, plataforma: string) {
  return funcion<{ url?: string; telegram?: CodigoTelegram }>(
    'zernio-canales', { accion: 'conectar', negocio_id: negocioId, plataforma }, 'No se pudo obtener el enlace de Zernio.',
  )
}

/** Telegram: ¿ya llegó el código al bot? Devuelve 'pending', 'connected' o 'expired'. */
export async function revisarTelegram(negocioId: string, codigo: string): Promise<string> {
  const { estado } = await funcion<{ estado: string }>(
    'zernio-canales', { accion: 'telegram_revisar', negocio_id: negocioId, codigo }, 'No se pudo comprobar la conexión de Telegram.',
  )
  return estado
}

export async function activarDemo(negocioId: string) {
  revisar((await supabase.rpc('activar_demo', { p_negocio: negocioId })).error)
}

/** Simula un mensaje entrante en un canal de demostración. Devuelve el id de la conversación. */
export async function simularMensajeDemo(negocioId: string): Promise<number> {
  const { data, error } = await supabase.rpc('simular_mensaje_demo', { p_negocio: negocioId })
  revisar(error)
  // Si la IA está encendida, le responde al "cliente" de demostración (no se espera la respuesta)
  supabase.functions.invoke('ia-responder', { body: { conversacion_id: data } }).catch(() => undefined)
  return data as number
}

export async function borrarDemo(negocioId: string) {
  revisar((await supabase.rpc('borrar_demo', { p_negocio: negocioId })).error)
}

// ---------------------------------------------------------------
// Reportes y guía de inicio
// ---------------------------------------------------------------

/** Zona horaria del navegador (para cortar los días y los meses de los reportes). */
const zona = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'

/** `mes` en formato AAAA-MM. */
export async function reporteConversaciones(negocioId: string, mes: string): Promise<FilaReporteConversaciones[]> {
  const { data, error } = await supabase.rpc('reporte_conversaciones', { p_negocio: negocioId, p_mes: `${mes}-01`, p_zona: zona() })
  revisar(error)
  return (data ?? []) as FilaReporteConversaciones[]
}

export async function reporteAgentes(negocioId: string, mes: string): Promise<FilaReporteAgentes[]> {
  const { data, error } = await supabase.rpc('reporte_agentes', { p_negocio: negocioId, p_mes: `${mes}-01`, p_zona: zona() })
  revisar(error)
  return ((data ?? []) as FilaReporteAgentes[]).map((f) => ({
    ...f,
    primera_respuesta_seg: f.primera_respuesta_seg === null ? null : Number(f.primera_respuesta_seg),
  }))
}

export async function reporteOportunidades(negocioId: string, mes: string): Promise<ReporteOportunidades> {
  const { data, error } = await supabase.rpc('reporte_oportunidades', { p_negocio: negocioId, p_mes: `${mes}-01`, p_zona: zona() })
  revisar(error)
  const reporte = data as ReporteOportunidades
  return {
    etapas: reporte.etapas.map((e) => ({ ...e, monto: Number(e.monto) })),
    cerradas: reporte.cerradas.map((c) => ({ ...c, monto: Number(c.monto) })),
  }
}

export async function datosGuia(negocioId: string): Promise<DatosGuia> {
  const { data, error } = await supabase.rpc('datos_guia', { p_negocio: negocioId })
  revisar(error)
  return data as DatosGuia
}

// ---------------------------------------------------------------
// Ventana para responder
// ---------------------------------------------------------------

const HORA = 60 * 60 * 1000

/**
 * ¿Se le puede escribir al cliente ahora?
 *  - WhatsApp: solo dentro de las 24 horas desde su último mensaje.
 *  - Instagram y Facebook: hasta 7 días (pasadas 24 horas, la respuesta sale
 *    con la etiqueta de "agente humano" que documenta Zernio).
 *  - TikTok: solo dentro de las 48 horas.
 *  - Telegram, X y Bluesky: siempre.
 * La base de datos vuelve a revisarlo al enviar.
 */
export function ventanaDeRespuesta(c: Pick<Conversacion, 'plataforma' | 'ultimo_entrante_en'>, ahora = Date.now()): 'abierta' | 'humano' | 'cerrada' {
  const pasado = c.ultimo_entrante_en ? ahora - new Date(c.ultimo_entrante_en).getTime() : Infinity
  if (c.plataforma === 'whatsapp') return pasado <= 24 * HORA ? 'abierta' : 'cerrada'
  // TikTok: solo se puede responder dentro de las 48 horas
  if (c.plataforma === 'tiktok') return pasado <= 48 * HORA ? 'abierta' : 'cerrada'
  // Telegram, X y Bluesky no tienen ventana de tiempo
  if (c.plataforma !== 'instagram' && c.plataforma !== 'facebook') return 'abierta'
  if (pasado <= 24 * HORA) return 'abierta'
  return pasado <= 7 * 24 * HORA ? 'humano' : 'cerrada'
}
