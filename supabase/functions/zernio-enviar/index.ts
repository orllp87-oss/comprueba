/**
 * ============================================================
 *  Función del servidor: zernio-enviar
 * ============================================================
 *  La llama el chat para enviar un mensaje de texto por WhatsApp, Instagram
 *  o Facebook a través de Zernio. La llave de Zernio nunca llega al navegador.
 *
 *  Acciones (POST con { accion, ... }):
 *    enviar      { conversacion_id, texto, clave }  -> envía un mensaje nuevo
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
import { estadoDeEntrega, llamar, motivoDeError, zernio, ZERNIO_LLAVE, type Admin } from '../_compartido/zernio.ts'

// deno-lint-ignore no-explicit-any
type Json = any

/** Lo que devuelven preparar_envio() y reintentar_envio(). */
type DatosEnvio = {
  mensaje: { id: number; conversacion_id: number; texto: string; estado: string; idempotency_key: string; intentos: number; creado_en: string }
  ya_existia: boolean
  reintento?: boolean
  zernio_conversation_id: string
  zernio_account_id: string
  plataforma: string
  es_demo: boolean
  etiqueta_humana: boolean
}

const dormir = (ms: number) => new Promise((listo) => setTimeout(listo, ms))

/** Deja una tarea corriendo después de responder (para la demostración). */
function enSegundoPlano(tarea: Promise<unknown>) {
  // deno-lint-ignore no-explicit-any
  const runtime = (globalThis as any).EdgeRuntime
  if (runtime?.waitUntil) runtime.waitUntil(tarea)
}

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
      })
    } else if (cuerpo?.accion === 'reintentar') {
      preparado = await ctx.supabase.rpc('reintentar_envio', { p_mensaje: Number(cuerpo.mensaje_id) })
    } else {
      return Response.json({ error: 'Acción no reconocida.' }, { status: 400 })
    }
    if (preparado.error) return errorSql(preparado.error)

    // Paso 2 y 3: enviar por Zernio y guardar el resultado
    try {
      const mensaje = await despachar(admin, preparado.data as DatosEnvio)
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

const confirmar = (admin: Admin, mensajeId: number, zernioId: string | null, estado = 'enviado') =>
  llamar(admin, 'zernio_confirmar_envio', { p_mensaje: mensajeId, p_zernio_id: zernioId, p_estado: estado })

const fallar = (admin: Admin, mensajeId: number, motivo: string) =>
  llamar(admin, 'zernio_fallar_envio', { p_mensaje: mensajeId, p_error: motivo })

async function despachar(admin: Admin, datos: DatosEnvio): Promise<Json> {
  const m = datos.mensaje

  // La misma clave ya se había procesado: devolvemos el mismo mensaje, sin reenviar
  if (m.estado !== 'enviando') return m

  // ---------- Modo demo ----------
  if (datos.es_demo) {
    const fila = await confirmar(admin, m.id, `demo-out-${crypto.randomUUID()}`)
    enSegundoPlano(
      (async () => {
        await dormir(1200)
        await confirmar(admin, m.id, null, 'entregado')
        await dormir(1300)
        await confirmar(admin, m.id, null, 'leido')
        await dormir(2000)
        await llamar(admin, 'zernio_respuesta_demo', { p_conversacion: m.conversacion_id })
      })().catch((error) => console.error('demo:', error.message)),
    )
    return fila
  }

  if (!ZERNIO_LLAVE) {
    return fallar(admin, m.id, 'Falta configurar la llave de Zernio (ZERNIO_API_KEY). Pídele al Dueño que revise la pantalla Canales.')
  }

  // Si este mensaje ya se intentó enviar antes (reintento, o la misma clave llegó dos
  // veces), primero miramos en Zernio si ya salió.
  if (datos.reintento || datos.ya_existia) {
    const previo = await buscarEnviado(admin, datos)
    if (previo === 'sin_respuesta') {
      return fallar(admin, m.id, 'No pudimos comprobar en Zernio si el mensaje ya había salido. Espera un momento y vuelve a intentar.')
    }
    if (previo) return confirmar(admin, m.id, previo.id, previo.estado)
  }

  // POST /v1/inbox/conversations/{conversationId}/messages
  const r = await zernio('POST', `/inbox/conversations/${encodeURIComponent(datos.zernio_conversation_id)}/messages`, {
    cuerpo: {
      accountId: datos.zernio_account_id,
      message: m.texto,
      // Instagram y Facebook, pasadas 24 horas: respuesta escrita por una persona
      // (según Zernio, válida hasta 7 días después del último mensaje del cliente)
      ...(datos.etiqueta_humana ? { messagingType: 'MESSAGE_TAG', messageTag: 'HUMAN_AGENT' } : {}),
    },
    // Una clave por intento: la misma petición repetida no envía dos veces
    cabeceras: { 'Idempotency-Key': `${m.idempotency_key}-${m.intentos}` },
    // 429: espera Retry-After y reintenta con la misma clave
    esperarLimite: true,
  })

  if (r.estado >= 200 && r.estado < 300) {
    const zernioId = typeof r.cuerpo?.data?.messageId === 'string' ? r.cuerpo.data.messageId : null
    return confirmar(admin, m.id, zernioId)
  }

  // Sin respuesta, 5xx, o 409 "la misma clave se sigue procesando": puede que el mensaje
  // haya salido. NO se reintenta a ciegas: se consulta primero.
  const dudoso = r.estado === 0 || r.estado >= 500 || (r.estado === 409 && r.cuerpo?.code !== 'not_thread_owner')
  if (dudoso) {
    await dormir(2000)
    const previo = await buscarEnviado(admin, datos)
    if (previo && previo !== 'sin_respuesta') return confirmar(admin, m.id, previo.id, previo.estado)
    return fallar(
      admin,
      m.id,
      previo === 'sin_respuesta'
        ? 'Zernio tuvo un error y no pudimos comprobar si el mensaje salió. Revisa el chat antes de reintentar.'
        : 'Zernio tuvo un error y comprobamos que el mensaje no salió. Puedes reintentarlo.',
    )
  }

  // 400 (PLATFORM_LIMITATION, rechazo de la plataforma...), 401, 403, 422, 429 agotado
  return fallar(admin, m.id, motivoDeError(r))
}

/**
 * Consulta en Zernio los últimos mensajes de la conversación para saber si
 * nuestro mensaje ya salió (mismo texto, saliente y posterior a nuestro intento).
 * Devuelve el mensaje encontrado, null si no está, o 'sin_respuesta' si no se pudo consultar.
 */
async function buscarEnviado(admin: Admin, datos: DatosEnvio): Promise<{ id: string; estado: string } | null | 'sin_respuesta'> {
  const m = datos.mensaje
  // GET /v1/inbox/conversations/{conversationId}/messages
  const r = await zernio('GET', `/inbox/conversations/${encodeURIComponent(datos.zernio_conversation_id)}/messages`, {
    consulta: { accountId: datos.zernio_account_id, limit: 30, sortOrder: 'desc' },
    esperarLimite: true,
    esperaMaxima: 20,
  })
  if (r.estado !== 200 || !Array.isArray(r.cuerpo?.messages)) return 'sin_respuesta'

  const desde = new Date(m.creado_en).getTime() - 60_000
  const candidatos = r.cuerpo.messages.filter(
    (z: Json) =>
      z?.direction === 'outgoing' &&
      typeof z.id === 'string' &&
      String(z.message ?? '').trim() === m.texto.trim() &&
      new Date(z.createdAt ?? z.sentAt ?? 0).getTime() >= desde,
  )
  if (candidatos.length === 0) return null

  // Descarta los que ya pertenecen a OTRO mensaje del CRM (dos mensajes con el mismo texto)
  const { data: usados } = await admin
    .from('mensajes')
    .select('zernio_message_id')
    .eq('conversacion_id', m.conversacion_id)
    .neq('id', m.id)
    .in('zernio_message_id', candidatos.map((z: Json) => z.id))
  const ocupados = new Set((usados ?? []).map((u: Json) => u.zernio_message_id))
  const libre = candidatos.find((z: Json) => !ocupados.has(z.id))
  return libre ? { id: libre.id, estado: estadoDeEntrega(libre.deliveryStatus) } : null
}
