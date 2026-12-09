/**
 * La IA entiende las fotos y los audios que envían los clientes.
 *
 *  • Fotos: se descargan y se le pasan a la IA junto con la conversación
 *    (Anthropic y OpenAI leen imágenes JPEG, PNG, GIF y WebP).
 *  • Audios: se convierten a texto (transcripción). Esto lo hace OpenAI, así que
 *    necesita el secreto OPENAI_API_KEY aunque las respuestas las escriba
 *    Anthropic, que no recibe audio. La transcripción se guarda en el mensaje
 *    para no pagarla dos veces y para que el equipo la lea en el chat.
 *
 * Lo usan responder-ia.ts (la IA que responde sola) e ia-conversacion
 * (botones Sugerir y Resumir).
 */
import { transcribirAudio, type ImagenIA } from './ia.ts'
import { ZERNIO_LLAVE, ZERNIO_URL, type Admin } from './zernio.ts'

// deno-lint-ignore no-explicit-any
type Json = any

/** Mensaje de la conversación, como está en la tabla `mensajes`. */
export type FilaConMedios = {
  id: number
  zernio_message_id: string | null
  direccion: string
  texto: string | null
  adjuntos: Json[] | null
}

/** Cuántas fotos y audios recientes del cliente se procesan en cada pedido a la IA. */
const MAX_IMAGENES = 3
const MAX_AUDIOS = 3
/** Tamaños máximos: las imágenes viajan dentro del pedido a la IA (límite de 5 MB ya codificadas). */
const MAX_BYTES_IMAGEN = 3.5 * 1024 * 1024
const MAX_BYTES_AUDIO = 20 * 1024 * 1024
const TIPOS_DE_IMAGEN = ['image/jpeg', 'image/png', 'image/gif', 'image/webp']

const NOMBRES: Record<string, string> = { image: 'una foto', video: 'un video', audio: 'un audio', file: 'un documento', sticker: 'un sticker' }

/**
 * Prepara la conversación para la IA: devuelve el texto de cada mensaje (con la
 * transcripción de los audios) y las fotos recientes del cliente.
 * Nunca lanza errores: si un archivo no se puede leer, se describe como antes
 * ("[envió una foto]") y la IA sigue con lo demás.
 */
export async function prepararMedios(
  admin: Admin, conversacionId: number, mensajes: FilaConMedios[],
): Promise<{ lineas: string[]; imagenes: ImagenIA[] }> {
  const origen = await origenDe(admin, conversacionId)
  const imagenes: ImagenIA[] = []
  const notas = new Map<string, string>() // "idMensaje:indice" -> cómo se le describe a la IA
  let audios = 0

  // Del más nuevo al más antiguo: lo reciente es lo que importa para responder
  for (const m of [...mensajes].reverse()) {
    if (m.direccion !== 'entrante') continue
    const adjuntos = Array.isArray(m.adjuntos) ? m.adjuntos : []
    for (let i = 0; i < adjuntos.length; i++) {
      const a = adjuntos[i]
      const clave = `${m.id}:${i}`

      if (a?.tipo === 'audio') {
        let texto: string | null = typeof a.transcripcion === 'string' ? a.transcripcion : null
        if (texto === null && audios < MAX_AUDIOS) {
          audios++
          const archivo = await descargar(origen, m, i, MAX_BYTES_AUDIO)
          texto = archivo ? await transcribirAudio(archivo.bytes, archivo.mime).catch(() => null) : null
          if (texto) await guardarTranscripcion(admin, m, i, texto)
        }
        if (texto) notas.set(clave, `[audio del cliente, transcrito: "${texto.slice(0, 1500)}"]`)
      }

      if (a?.tipo === 'image' && imagenes.length < MAX_IMAGENES) {
        const archivo = await descargar(origen, m, i, MAX_BYTES_IMAGEN)
        if (archivo && TIPOS_DE_IMAGEN.includes(archivo.mime)) {
          imagenes.unshift({ mime: archivo.mime, base64: aBase64(archivo.bytes) })
          notas.set(clave, '[foto del cliente: va adjunta]')
        }
      }
    }
  }

  const lineas = mensajes.map((m) => {
    const partes: string[] = []
    const texto = (m.texto ?? '').trim()
    if (texto) partes.push(texto.slice(0, 1500))
    const adjuntos = Array.isArray(m.adjuntos) ? m.adjuntos : []
    adjuntos.forEach((a, i) => {
      if (a?.tipo === 'reaction') partes.push(`[reaccionó con ${a.emoji ?? 'un emoji'}]`)
      else partes.push(notas.get(`${m.id}:${i}`) ?? `[envió ${NOMBRES[a?.tipo ?? ''] ?? 'un adjunto'} que no se pudo leer]`)
    })
    return `${m.direccion === 'entrante' ? 'Cliente' : 'Negocio'}: ${partes.join(' ') || '[mensaje sin texto]'}`
  })

  return { lineas, imagenes }
}

type Origen = { conversacion: string; cuenta: string; esDemo: boolean } | null

/** Datos de Zernio de la conversación (para pedir de nuevo un archivo cuyo enlace caducó). */
async function origenDe(admin: Admin, conversacionId: number): Promise<Origen> {
  const { data } = await admin
    .from('conversaciones')
    .select('zernio_conversation_id, canal:canales(zernio_account_id, es_demo)')
    .eq('id', conversacionId)
    .maybeSingle()
  if (!data?.canal) return null
  return { conversacion: data.zernio_conversation_id, cuenta: data.canal.zernio_account_id, esDemo: Boolean(data.canal.es_demo) }
}

/** Descarga un adjunto entrante. Devuelve null si no se puede o si pesa demasiado. */
async function descargar(origen: Origen, m: FilaConMedios, indice: number, maximo: number): Promise<{ bytes: Uint8Array; mime: string } | null> {
  const adjunto = m.adjuntos?.[indice]
  const url = typeof adjunto?.url === 'string' ? adjunto.url : ''
  const origenZernio = new URL(ZERNIO_URL).origin
  const conLlave = { Authorization: `Bearer ${ZERNIO_LLAVE}` }
  const pedir = (direccion: string, cabeceras: Record<string, string>) =>
    fetch(direccion, { headers: cabeceras, signal: AbortSignal.timeout(30_000) }).catch(() => null)

  let respuesta: Response | null = null
  // 1) La dirección guardada: solo direcciones seguras (https) o de Zernio, y la llave solo viaja a Zernio
  const deZernio = url.startsWith(origenZernio)
  if (deZernio || /^https:\/\//i.test(url)) respuesta = await pedir(url, deZernio ? conLlave : {})

  // 2) Si caducó (Instagram y Facebook), se pide una dirección nueva a Zernio
  if ((!respuesta || !respuesta.ok) && origen && !origen.esDemo && ZERNIO_LLAVE && m.zernio_message_id) {
    await respuesta?.body?.cancel().catch(() => undefined)
    respuesta = await pedir(
      `${ZERNIO_URL}/inbox/conversations/${encodeURIComponent(origen.conversacion)}/messages/${encodeURIComponent(m.zernio_message_id)}` +
        `/attachments/${indice}?accountId=${encodeURIComponent(origen.cuenta)}`,
      conLlave,
    )
  }
  if (!respuesta || !respuesta.ok) return null
  if (Number(respuesta.headers.get('content-length') ?? 0) > maximo) {
    await respuesta.body?.cancel().catch(() => undefined)
    return null
  }
  const bytes = new Uint8Array(await respuesta.arrayBuffer())
  if (bytes.byteLength === 0 || bytes.byteLength > maximo) return null
  const mime = (respuesta.headers.get('content-type') ?? adjunto?.mime ?? '').split(';')[0].trim().toLowerCase()
  return { bytes, mime: mime || String(adjunto?.mime ?? 'application/octet-stream') }
}

/** Guarda la transcripción dentro del adjunto: el chat la muestra y no se vuelve a pedir. */
async function guardarTranscripcion(admin: Admin, m: FilaConMedios, indice: number, texto: string) {
  const adjuntos = (m.adjuntos ?? []).map((a, i) => (i === indice ? { ...a, transcripcion: texto.slice(0, 4000) } : a))
  m.adjuntos = adjuntos
  const { error } = await admin.from('mensajes').update({ adjuntos }).eq('id', m.id)
  if (error) console.error('No se pudo guardar la transcripción del mensaje', m.id, error.message)
}

/** Bytes -> texto base64 (por partes, para no agotar la memoria con archivos grandes). */
function aBase64(bytes: Uint8Array): string {
  let binario = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binario += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binario)
}
