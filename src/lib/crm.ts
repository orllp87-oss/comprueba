import { FunctionsHttpError, type PostgrestError } from '@supabase/supabase-js'
import { supabase } from './supabase'
import type {
  Adjunto, Agente, AjustesAtencion, AjustesIA, Campana, Canal, Contacto, Conversacion, DatosGuia, EstadoZernio, Etapa, Etiqueta,
  FilaReporteAgentes, FilaReporteConversaciones, Identidad, Mensaje, Oportunidad, Plantilla, ReporteOportunidades, RespuestaRapida,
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

const CAMPOS_CONVERSACION = '*, contacto:contactos(id, nombre, telefono), etiquetas:conversacion_etiquetas(etiqueta_id)'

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

const CAMPOS_MENSAJE = 'id, conversacion_id, direccion, texto, adjuntos, estado, autor_id, es_ia, idempotency_key, error, creado_en, plantilla'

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
export async function enviarMensaje(conversacionId: number, texto: string, clave: string, extra: ExtraDeEnvio = {}): Promise<Mensaje> {
  const { mensaje } = await funcion<{ mensaje: Mensaje }>(
    'zernio-enviar', { accion: 'enviar', conversacion_id: conversacionId, texto, clave, ...extra }, 'No se pudo enviar el mensaje.',
  )
  return mensaje
}

/** Lo que puede acompañar a un envío: un archivo ya subido, o una plantilla de WhatsApp con sus datos. */
export type ExtraDeEnvio = { adjunto?: Adjunto; plantilla_id?: number; variables?: string[] }

/** Tamaño máximo de un archivo para enviar (16 MB, el límite del depósito). */
export const MAXIMO_ADJUNTO = 16 * 1024 * 1024

/** Tipo de adjunto según el archivo: foto, video, audio o documento. */
export function tipoDeArchivo(archivo: File): string {
  const [grupo] = archivo.type.split('/')
  return grupo === 'image' || grupo === 'video' || grupo === 'audio' ? grupo : 'file'
}

/**
 * Sube un archivo al depósito privado "adjuntos" (carpeta del negocio y de la
 * conversación) y devuelve los datos para enviarlo con enviarMensaje().
 */
export async function subirAdjunto(negocioId: string, conversacionId: number, archivo: File): Promise<Adjunto> {
  if (archivo.size > MAXIMO_ADJUNTO) throw new Error('El archivo pesa más de 16 MB. Elige uno más liviano.')
  const extension = archivo.name.includes('.') ? archivo.name.split('.').pop()!.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8) : ''
  const ruta = `${negocioId}/${conversacionId}/${crypto.randomUUID()}${extension ? `.${extension}` : ''}`
  const { error } = await supabase.storage.from('adjuntos').upload(ruta, archivo, { contentType: archivo.type || undefined })
  if (error) throw new Error('No se pudo subir el archivo. Revisa tu conexión y vuelve a intentar.')
  return { tipo: tipoDeArchivo(archivo), ruta, mime: archivo.type, nombre: archivo.name }
}

/** Enlace temporal para ver un archivo que envió el equipo. */
export async function enlaceDeAdjunto(ruta: string): Promise<string> {
  const { data, error } = await supabase.storage.from('adjuntos').createSignedUrl(ruta, 60 * 60)
  if (error || !data) throw new Error('No se pudo abrir el archivo.')
  return data.signedUrl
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
    .from('ajustes_ia').select('activa, instrucciones, solo_fuera_de_horario, traspaso, ultimo_error, ultimo_error_en').eq('negocio_id', negocioId).maybeSingle()
  revisar(error)
  return (data as AjustesIA | null) ?? { activa: false, instrucciones: '', solo_fuera_de_horario: false, traspaso: true, ultimo_error: null, ultimo_error_en: null }
}

export async function guardarAjustesIA(
  negocioId: string, activa: boolean, instrucciones: string, opciones: { solo_fuera_de_horario?: boolean; traspaso?: boolean } = {},
) {
  const { error } = await supabase
    .from('ajustes_ia')
    .upsert({ negocio_id: negocioId, activa, instrucciones: instrucciones.trim(), ...opciones, actualizado_en: new Date().toISOString() })
  revisar(error)
}

/** Detiene (o reactiva) la IA en una conversación. Al detenerla queda a cargo de quien lo pide. */
export async function pausarIA(conversacionId: number, pausar: boolean) {
  revisar((await supabase.rpc('pausar_ia', { p_conversacion: conversacionId, p_pausar: pausar })).error)
}

/** ¿Hay una llave de IA guardada en Supabase, y de qué proveedor? (nunca se devuelve la llave) */
export type EstadoIA = {
  llave_configurada: boolean
  proveedor: 'anthropic' | 'openai' | null
  /** ¿Puede transcribir audios? (necesita la llave de OpenAI) */
  audios: boolean
}

export const estadoIA = () => funcion<EstadoIA>('ia-conversacion', { accion: 'estado' }, 'No se pudo consultar el estado de la IA.')

/** Le hace una pregunta corta a la IA para comprobar que la llave funciona. */
export const probarIA = (negocioId: string) =>
  funcion<{ ok: boolean; error?: string }>('ia-conversacion', { accion: 'probar', negocio_id: negocioId }, 'No se pudo probar la IA.')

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

/** Une dos contactos que son la misma persona: todo lo del duplicado pasa al principal. */
export async function unirContactos(principalId: number, duplicadoId: number) {
  revisar((await supabase.rpc('unir_contactos', { p_principal: principalId, p_duplicado: duplicadoId })).error)
}

// ---------------------------------------------------------------
// Etiquetas
// ---------------------------------------------------------------

export async function listarEtiquetas(negocioId: string): Promise<Etiqueta[]> {
  const { data, error } = await supabase.from('etiquetas').select('id, negocio_id, nombre').eq('negocio_id', negocioId).order('nombre')
  revisar(error)
  return (data ?? []) as Etiqueta[]
}

export async function guardarEtiqueta(negocioId: string, id: number | null, nombre: string) {
  const { error } = id
    ? await supabase.from('etiquetas').update({ nombre: nombre.trim() }).eq('id', id)
    : await supabase.from('etiquetas').insert({ negocio_id: negocioId, nombre: nombre.trim() })
  if (error?.code === '23505') throw new Error('Ya existe una etiqueta con ese nombre.')
  revisar(error)
}

export async function borrarEtiqueta(id: number) {
  revisar((await supabase.from('etiquetas').delete().eq('id', id)).error)
}

/** Pone o quita una etiqueta en una conversación. */
export async function etiquetarConversacion(conversacionId: number, etiquetaId: number, poner: boolean) {
  revisar((await supabase.rpc('etiquetar_conversacion', { p_conversacion: conversacionId, p_etiqueta: etiquetaId, p_poner: poner })).error)
}

// ---------------------------------------------------------------
// Plantillas de WhatsApp y campañas
// ---------------------------------------------------------------

export async function listarPlantillas(negocioId: string): Promise<Plantilla[]> {
  const { data, error } = await supabase
    .from('plantillas_whatsapp').select('id, canal_id, nombre, idioma, categoria, estado, cuerpo, variables, compatible')
    .eq('negocio_id', negocioId).order('nombre')
  revisar(error)
  return (data ?? []) as Plantilla[]
}

/** Trae de Zernio las plantillas aprobadas por Meta. Devuelve cuántas encontró. */
export async function sincronizarPlantillas(negocioId: string): Promise<{ canales: number; plantillas: number }> {
  return funcion('zernio-campanas', { accion: 'plantillas', negocio_id: negocioId }, 'No se pudieron traer las plantillas.')
}

/** Texto de una plantilla con sus datos puestos (los que falten quedan como {{1}}). */
export function textoDePlantilla(cuerpo: string, variables: string[]) {
  return variables.reduce((texto, valor, i) => (valor.trim() ? texto.replaceAll(`{{${i + 1}}}`, valor.trim()) : texto), cuerpo)
}

export async function listarCampanas(negocioId: string): Promise<Campana[]> {
  const { data, error } = await supabase.from('campanas').select('*').eq('negocio_id', negocioId).order('creado_en', { ascending: false }).limit(200)
  revisar(error)
  return (data ?? []) as Campana[]
}

/** Crea la campaña en borrador y devuelve a cuántas personas llegaría. */
export async function crearCampana(
  negocioId: string, nombre: string, plantillaId: number, variables: string[], etiquetaId: number | null,
): Promise<{ id: number; total: number }> {
  const { data, error } = await supabase.rpc('crear_campana', {
    p_negocio: negocioId, p_nombre: nombre, p_plantilla: plantillaId, p_variables: variables.map((v) => v.trim()), p_etiqueta: etiquetaId,
  })
  revisar(error)
  return data as { id: number; total: number }
}

/** Envía una campaña en borrador. Solo se puede enviar una vez. */
export async function enviarCampana(id: number): Promise<Campana> {
  const { campana } = await funcion<{ campana: Campana }>('zernio-campanas', { accion: 'enviar', campana_id: id }, 'No se pudo enviar la campaña.')
  return campana
}

/** Consulta en Zernio cómo va una campaña enviada. */
export async function actualizarCampana(id: number) {
  await funcion('zernio-campanas', { accion: 'actualizar', campana_id: id }, 'No se pudo consultar la campaña.')
}

export async function borrarCampana(id: number) {
  revisar((await supabase.from('campanas').delete().eq('id', id)).error)
}

// ---------------------------------------------------------------
// Horario, reparto automático y recordatorios
// ---------------------------------------------------------------

/** Zona horaria del navegador (ej: America/Guayaquil). */
export const zonaDelNavegador = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'

export async function leerAjustesAtencion(negocioId: string): Promise<AjustesAtencion> {
  const { data, error } = await supabase
    .from('ajustes_atencion')
    .select('usar_horario, zona, dias, abre, cierra, asignacion_automatica, horas_sin_respuesta, recordar_oportunidades')
    .eq('negocio_id', negocioId).maybeSingle()
  revisar(error)
  const fila = data as AjustesAtencion | null
  if (!fila) {
    return {
      usar_horario: false, zona: zonaDelNavegador(), dias: [1, 2, 3, 4, 5], abre: '09:00', cierra: '18:00',
      asignacion_automatica: false, horas_sin_respuesta: 0, recordar_oportunidades: true,
    }
  }
  // La base de datos devuelve las horas con segundos (09:00:00)
  return { ...fila, abre: fila.abre.slice(0, 5), cierra: fila.cierra.slice(0, 5) }
}

export async function guardarAjustesAtencion(negocioId: string, ajustes: AjustesAtencion) {
  const { error } = await supabase
    .from('ajustes_atencion')
    .upsert({ negocio_id: negocioId, ...ajustes, dias: [...ajustes.dias].sort(), actualizado_en: new Date().toISOString() })
  revisar(error)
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
const zona = zonaDelNavegador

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
