/**
 * ============================================================
 *  Función del servidor: zernio-enviar
 * ============================================================
 *  La llama el chat para enviar un mensaje de texto por WhatsApp, Instagram
 *  o Facebook a través de Zernio. La llave de Zernio nunca llega al navegador.
 *
 *  Acciones (POST con { accion, ... }):
 *    enviar      { conversacion_id, texto, clave }  -> envía un mensaje nuevo
 *                + adjunto { tipo, ruta, mime, nombre }   -> con un archivo (foto, documento, audio, video)
 *                + plantilla_id, variables               -> una plantilla de WhatsApp (sirve pasadas las 24 horas)
 *    reintentar  { mensaje_id }                     -> reintenta uno que falló
 *    leida       { conversacion_id }                -> marca la conversación como leída
 *
 *  Reglas para no enviar nunca dos veces (PRD, sección 4):
 *   • Cada mensaje viaja con una cabecera Idempotency-Key única. Si la misma
 *     petición llega dos veces, Zernio devuelve la respuesta original.
 *   • Error 500 o 502: NO se reintenta a ciegas. Primero se consultan los
 *     mensajes de la conversación para ver si ya salió. Si no salió, queda
 *     como "falló" y el agente decide si lo reintenta.
 *   • Error 429 (límite de solicitudes por minuto): se espera lo que indique
 *     Retry-After y se reintenta con la misma clave. El agente ve "enviando…".
 *   • Error 400 con PLATFORM_LIMITATION (o rechazo de la plataforma): se
 *     muestra el motivo al agente.
 *
 *  Canales de demostración: no llaman a Zernio. El mensaje se marca como
 *  enviado, luego entregado y leído, y el "cliente" contesta solo.
 * ============================================================
 */
import '@supabase/functions-js/edge-runtime.d.ts'
import { withSupabase } from '@supabase/server'
import { despachar, type DatosEnvio } from '../_compartido/envio.ts'
import { responderUltimoConIA } from '../_compartido/responder-ia.ts'
import { motivoDeError, zernio, ZERNIO_LLAVE, type Admin } from '../_compartido/zernio.ts'

export default {
  fetch: withSupabase({ auth: 'user' }, async (req, ctx) => {
    if (req.method !== 'POST') {
      return Response.json({ error: 'Usa el método POST.' }, { status: 405 })
    }
    const cuerpo = await req.json().catch(() => null)
    const admin = ctx.supabaseAdmin as unknown as Admin

    // ---------- Marcar como leída (en el CRM y en Zernio) ----------
    if (cuerpo?.accion === 'leida') {
      const id = Number(cuerpo.conversacion_id)
      const marcar = await ctx.supabase.rpc('marcar_leida', { p_conversacion: id })
      if (marcar.error) return errorSql(marcar.error)
      const { data } = await ctx.supabase.rpc('datos_para_leer', { p_conversacion: id })
      if (data && !data.es_demo && ZERNIO_LLAVE) {
        // POST /v1/inbox/conversations/{conversationId}/read  { accountId }
        const r = await zernio('POST', `/inbox/conversations/${encodeURIComponent(data.zernio_conversation_id)}/read`, {
          cuerpo: { accountId: data.zernio_account_id },
        })
        if (r.estado !== 200) console.error('No se pudo marcar como leída en Zernio:', r.estado, motivoDeError(r))
      }
      return Response.json({ ok: true })
    }

    // ---------- Enviar o reintentar ----------
    // Paso 1: la base de datos valida (acceso, ventana de 24 horas, texto) con los
    // permisos de quien envía y deja el mensaje como "enviando".
    let preparado
    if (cuerpo?.accion === 'enviar') {
      preparado = await ctx.supabase.rpc('preparar_envio', {
        p_conversacion: Number(cuerpo.conversacion_id),
        p_texto: typeof cuerpo.texto === 'string' ? cuerpo.texto : '',
        p_clave: typeof cuerpo.clave === 'string' ? cuerpo.clave : null,
        // Opcionales: un archivo ya subido al depósito, o una plantilla de WhatsApp con sus datos
        p_adjunto: cuerpo.adjunto && typeof cuerpo.adjunto === 'object' ? cuerpo.adjunto : null,
        p_plantilla: cuerpo.plantilla_id ? Number(cuerpo.plantilla_id) : null,
        p_variables: Array.isArray(cuerpo.variables) ? cuerpo.variables.map(String) : null,
      })
    } else if (cuerpo?.accion === 'reintentar') {
      preparado = await ctx.supabase.rpc('reintentar_envio', { p_mensaje: Number(cuerpo.mensaje_id) })
    } else {
      return Response.json({ error: 'Acción no reconocida.' }, { status: 400 })
    }
    if (preparado.error) return errorSql(preparado.error)

    // Paso 2 y 3: enviar por Zernio y guardar el resultado
    try {
      const mensaje = await despachar(admin, preparado.data as DatosEnvio, {
        // Demostración: cuando el "cliente" contesta, la IA le responde si está encendida
        alResponderDemo: (conversacionId) => responderUltimoConIA(admin, conversacionId),
      })
      return Response.json({ ok: true, mensaje })
    } catch (error) {
      console.error('zernio-enviar: error inesperado', (error as Error).message)
      return Response.json({ error: 'No se pudo completar el envío. Revisa el estado del mensaje en el chat.' }, { status: 500 })
    }
  }),
}

/** Convierte un error de la base de datos en una respuesta para la app. */
function errorSql(error: { code?: string; message: string; hint?: string | null }) {
  const propio = error.code === 'P0001' || error.code === '42501'
  return Response.json(
    { error: propio ? error.message : 'No se pudo enviar el mensaje. Inténtalo de nuevo.', codigo: error.hint ?? null },
    { status: error.code === '42501' ? 403 : 400 },
  )
}
