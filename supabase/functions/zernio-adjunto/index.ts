/**
 * ============================================================
 *  Función del servidor: zernio-adjunto
 * ============================================================
 *  Entrega al chat un adjunto entrante (foto, audio, documento).
 *
 *  ¿Por qué pasa por el servidor? Según la documentación de Zernio:
 *   • WhatsApp: la `url` del adjunto apunta a GET /v1/whatsapp/media/{mediaId},
 *     que exige la llave de la API (Authorization: Bearer). La llave no puede
 *     estar en el navegador.
 *   • Instagram y Facebook: la `url` es un enlace firmado que caduca. Cuando ya
 *     no sirve se pide uno nuevo con
 *     GET /v1/inbox/conversations/{id}/messages/{messageId}/attachments/{index}.
 *
 *  POST { mensaje_id, indice } -> el archivo (solo si la persona puede ver ese mensaje).
 * ============================================================
 */
import '@supabase/functions-js/edge-runtime.d.ts'
import { withSupabase } from '@supabase/server'
import { ZERNIO_LLAVE, ZERNIO_URL } from '../_compartido/zernio.ts'

/** Tamaño máximo que se entrega (25 MB). */
const MAXIMO_BYTES = 25 * 1024 * 1024

export default {
  fetch: withSupabase({ auth: 'user' }, async (req, ctx) => {
    if (req.method !== 'POST') {
      return Response.json({ error: 'Usa el método POST.' }, { status: 405 })
    }
    const cuerpo = await req.json().catch(() => null)
    const indice = Number(cuerpo?.indice ?? 0)

    // Se lee con los permisos de la persona: si no puede ver el mensaje, no hay adjunto
    const { data: mensaje } = await ctx.supabase
      .from('mensajes')
      .select('id, conversacion_id, zernio_message_id, adjuntos')
      .eq('id', Number(cuerpo?.mensaje_id))
      .maybeSingle()
    const adjunto = Array.isArray(mensaje?.adjuntos) ? mensaje.adjuntos[indice] : null
    if (!mensaje || !adjunto || typeof adjunto.url !== 'string') {
      return Response.json({ error: 'No tienes acceso a este adjunto.' }, { status: 404 })
    }

    const { data: datos } = await ctx.supabase.rpc('datos_para_leer', { p_conversacion: mensaje.conversacion_id })
    if (!datos || datos.es_demo || !/^https:\/\//i.test(adjunto.url)) {
      return Response.json({ error: 'Este adjunto se abre directo desde la app.' }, { status: 400 })
    }
    if (!ZERNIO_LLAVE) {
      return Response.json({ error: 'Falta configurar la llave de Zernio (ZERNIO_API_KEY).' }, { status: 400 })
    }

    const conLlave = { Authorization: `Bearer ${ZERNIO_LLAVE}` }
    const origenZernio = new URL(ZERNIO_URL).origin

    // 1) La dirección guardada (con la llave solo si es de Zernio)
    let archivo = await fetch(adjunto.url, {
      headers: adjunto.url.startsWith(origenZernio) ? conLlave : {},
      signal: AbortSignal.timeout(30_000),
    }).catch(() => null)

    // 2) Si caducó (Instagram y Facebook), se pide una dirección nueva a Zernio
    if ((!archivo || !archivo.ok) && mensaje.zernio_message_id) {
      const ruta =
        `/inbox/conversations/${encodeURIComponent(datos.zernio_conversation_id)}` +
        `/messages/${encodeURIComponent(mensaje.zernio_message_id)}/attachments/${indice}` +
        `?accountId=${encodeURIComponent(datos.zernio_account_id)}`
      archivo = await fetch(ZERNIO_URL + ruta, { headers: conLlave, signal: AbortSignal.timeout(30_000) }).catch(() => null)
    }

    if (!archivo || !archivo.ok || !archivo.body) {
      return Response.json({ error: 'La plataforma ya no ofrece este archivo.' }, { status: 404 })
    }
    if (Number(archivo.headers.get('content-length') ?? 0) > MAXIMO_BYTES) {
      return Response.json({ error: 'El archivo es demasiado grande para abrirlo aquí.' }, { status: 413 })
    }

    return new Response(archivo.body, {
      headers: {
        'Content-Type': archivo.headers.get('content-type') ?? adjunto.mime ?? 'application/octet-stream',
        'Cache-Control': 'private, max-age=300',
      },
    })
  }),
}
