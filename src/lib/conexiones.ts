import { config } from '../config'
import { supabase } from './supabase'

/**
 * Conexiones con otras apps: llaves de API, avisos (webhooks) y la actividad
 * que otras apps avisan sobre un contacto.
 * (Módulo común a todas las apps de Viviendo de IA: este archivo va igual en app-base.)
 *
 * Las reglas se validan en la base de datos (migración *_conexiones.sql):
 * solo quien tiene el permiso `conexiones.gestionar` crea llaves y avisos.
 */

/** Llave para que otra app use la API de este negocio (tabla llaves_api). */
export type LlaveApi = {
  id: number
  nombre: string
  /** Primeros caracteres de la llave, para reconocerla. */
  prefijo: string
  permisos: ('leer' | 'escribir')[]
  creado_en: string
  ultimo_uso_en: string | null
  revocada_en: string | null
}

/** Dirección de otra app a la que se le avisa lo que pasa (tabla webhooks_salientes). */
export type AvisoSaliente = {
  id: number
  nombre: string
  url: string
  secreto: string
  llave_destino: string | null
  /** Eventos que se envían (vacío = todos). */
  eventos: string[]
  activo: boolean
  ultimo_envio_en: string | null
  ultimo_estado: number | null
  ultimo_error: string | null
}

/** Algo que otra app avisó sobre un contacto (tabla actividad_externa). */
export type ActividadExterna = {
  id: number
  app: string
  tipo: string
  titulo: string
  detalle: string | null
  fecha: string | null
  recibido_en: string
}

/** Dirección de la API de este negocio: es la que se pega en la otra app. */
export const URL_API = `${(import.meta.env.VITE_SUPABASE_URL ?? '').replace(/\/+$/, '')}/functions/v1/api`

/** Los errores de nuestras funciones SQL ya vienen en español (códigos P0001 y 42501). */
function revisar(error: { code?: string; message: string } | null) {
  if (!error) return
  if (error.code === 'P0001') throw new Error(error.message)
  if (error.code === '42501') throw new Error('No tienes permiso para hacer esto.')
  throw new Error('Ocurrió un error. Inténtalo de nuevo.')
}

/** Fecha corta con hora, en el idioma de la app ("8 dic, 10:30"). */
export function momento(fecha: string) {
  return new Intl.DateTimeFormat(config.region.idioma, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(fecha))
}

// ---------------------------------------------------------------
// Llaves de API
// ---------------------------------------------------------------

export async function listarLlavesApi(negocioId: string): Promise<LlaveApi[]> {
  const { data, error } = await supabase
    .from('llaves_api').select('id, nombre, prefijo, permisos, creado_en, ultimo_uso_en, revocada_en')
    .eq('negocio_id', negocioId).order('creado_en', { ascending: false })
  revisar(error)
  return (data ?? []) as LlaveApi[]
}

/** Crea una llave y la devuelve completa. Es la única vez que se puede ver. */
export async function crearLlaveApi(negocioId: string, nombre: string, permisos: string[]): Promise<string> {
  const { data, error } = await supabase.rpc('crear_llave_api', { p_negocio: negocioId, p_nombre: nombre, p_permisos: permisos })
  revisar(error)
  return (data as { llave: string }).llave
}

export async function revocarLlaveApi(id: number) {
  revisar((await supabase.rpc('revocar_llave_api', { p_llave: id })).error)
}

// ---------------------------------------------------------------
// Avisos a otras apps
// ---------------------------------------------------------------

const CAMPOS_AVISO = 'id, nombre, url, secreto, llave_destino, eventos, activo, ultimo_envio_en, ultimo_estado, ultimo_error'

export async function listarAvisos(negocioId: string): Promise<AvisoSaliente[]> {
  const { data, error } = await supabase.from('webhooks_salientes').select(CAMPOS_AVISO).eq('negocio_id', negocioId).order('id')
  revisar(error)
  return (data ?? []) as AvisoSaliente[]
}

export type DatosAviso = Pick<AvisoSaliente, 'nombre' | 'url' | 'llave_destino' | 'eventos' | 'activo'>

export async function guardarAviso(negocioId: string, id: number | null, datos: DatosAviso) {
  const fila = { ...datos, nombre: datos.nombre.trim(), url: datos.url.trim(), llave_destino: datos.llave_destino?.trim() || null }
  // La misma regla que la base de datos: dirección segura (https); http solo en tu computador
  if (!/^https:\/\/[^\s/]+/.test(fila.url) && !/^http:\/\/(localhost|127\.0\.0\.1|host\.docker\.internal)(:\d+)?(\/|$)/.test(fila.url)) {
    throw new Error('La dirección debe empezar con https:// (http solo sirve en tu computador).')
  }
  const { error } = id
    ? await supabase.from('webhooks_salientes').update(fila).eq('id', id)
    : await supabase.from('webhooks_salientes').insert({ negocio_id: negocioId, ...fila })
  revisar(error)
}

export async function borrarAviso(id: number) {
  revisar((await supabase.from('webhooks_salientes').delete().eq('id', id)).error)
}

/** Envía un aviso de ejemplo a esa dirección. */
export async function probarAviso(id: number) {
  revisar((await supabase.rpc('probar_webhook', { p_webhook: id })).error)
}

// ---------------------------------------------------------------
// Actividad que avisan otras apps
// ---------------------------------------------------------------

/** Lo que otras apps avisaron sobre un contacto (citas, ventas...), lo más reciente primero. */
export async function actividadDeContacto(contactoId: number): Promise<ActividadExterna[]> {
  const { data, error } = await supabase
    .from('actividad_externa').select('id, app, tipo, titulo, detalle, fecha, recibido_en')
    .eq('contacto_id', contactoId).order('recibido_en', { ascending: false }).limit(20)
  revisar(error)
  return (data ?? []) as ActividadExterna[]
}
