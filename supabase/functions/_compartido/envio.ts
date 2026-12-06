/**
 * Envío de un mensaje por Zernio sin enviarlo nunca dos veces.
 * Lo usan zernio-enviar (mensajes que escribe una persona) y responder-ia.ts
 * (mensajes que escribe la IA). Las reglas están explicadas en zernio-enviar.
 */
import { estadoDeEntrega, llamar, motivoDeError, zernio, ZERNIO_LLAVE, type Admin } from './zernio.ts'

// deno-lint-ignore no-explicit-any
type Json = any

/** Lo que devuelven preparar_envio(), reintentar_envio() y zernio_preparar_envio_ia(). */
export type DatosEnvio = {
  mensaje: {
    id: number; conversacion_id: number; texto: string | null; estado: string; idempotency_key: string; intentos: number; creado_en: string
    /** Archivo que envía el equipo: [{ tipo, ruta, mime, nombre }] (ruta en el depósito "adjuntos") */
    adjuntos?: { tipo: string; ruta?: string; mime?: string; nombre?: string }[] | null
    /** Plantilla de WhatsApp: { nombre, idioma, variables } */
    plantilla?: { nombre: string; idioma: string; variables: string[] } | null
  }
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

const confirmar = (admin: Admin, mensajeId: number, zernioId: string | null, estado = 'enviado') =>
  llamar(admin, 'zernio_confirmar_envio', { p_mensaje: mensajeId, p_zernio_id: zernioId, p_estado: estado })

const fallar = (admin: Admin, mensajeId: number, motivo: string) =>
  llamar(admin, 'zernio_fallar_envio', { p_mensaje: mensajeId, p_error: motivo })

/**
 * Envía por Zernio un mensaje que ya está guardado como "enviando" y anota el resultado.
 * `sinRespuestaDemo`: en los canales de demostración, el "cliente" no contesta solo
 * (se usa cuando quien envía es la IA, para que no conversen sin fin).
 */
export async function despachar(admin: Admin, datos: DatosEnvio, opciones: { sinRespuestaDemo?: boolean; alResponderDemo?: (conversacionId: number) => Promise<unknown> } = {}): Promise<Json> {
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
        if (opciones.sinRespuestaDemo) return
        await dormir(2000)
        await llamar(admin, 'zernio_respuesta_demo', { p_conversacion: m.conversacion_id })
        await opciones.alResponderDemo?.(m.conversacion_id)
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

  // Qué se envía: una plantilla de WhatsApp, un archivo (con o sin texto) o solo texto
  let contenido: Record<string, unknown>
  const adjunto = m.adjuntos?.[0]
  if (m.plantilla) {
    // Plantilla aprobada: lo único que WhatsApp acepta con la ventana de 24 horas cerrada.
    // Zernio pide exactamente un elemento con el nombre, el idioma y las variables del cuerpo.
    contenido = {
      template: {
        elements: [{
          name: m.plantilla.nombre,
          language: m.plantilla.idioma,
          ...(m.plantilla.variables?.length
            ? { components: [{ type: 'body', parameters: m.plantilla.variables.map((v) => ({ type: 'text', text: v })) }] }
            : {}),
        }],
      },
    }
  } else if (adjunto?.ruta) {
    // Zernio descarga el archivo desde un enlace: se le da uno temporal y firmado del depósito
    const { data: firmado } = await admin.storage.from('adjuntos').createSignedUrl(adjunto.ruta, 60 * 60)
    if (!firmado?.signedUrl) return fallar(admin, m.id, 'No encontramos el archivo. Vuelve a adjuntarlo.')
    contenido = {
      ...(m.texto ? { message: m.texto } : {}),
      attachmentUrl: firmado.signedUrl,
      attachmentType: adjunto.tipo,
      // WhatsApp muestra este nombre en los documentos
      ...(adjunto.tipo === 'file' && adjunto.nombre ? { attachmentName: adjunto.nombre } : {}),
    }
  } else {
    contenido = { message: m.texto }
  }

  // POST /v1/inbox/conversations/{conversationId}/messages
  const r = await zernio('POST', `/inbox/conversations/${encodeURIComponent(datos.zernio_conversation_id)}/messages`, {
    cuerpo: {
      accountId: datos.zernio_account_id,
      ...contenido,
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
    // Instagram y Facebook envían el archivo y el texto como dos mensajes (data.messageIds)
    const ids = r.cuerpo?.data
    const zernioId = typeof ids?.messageId === 'string' ? ids.messageId : typeof ids?.messageIds?.[0] === 'string' ? ids.messageIds[0] : null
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

  // Las plantillas y los archivos sin texto no se pueden reconocer por su texto:
  // no se sabe si salieron (el mensaje queda como fallido y la persona revisa el chat)
  if (m.plantilla || !m.texto) return 'sin_respuesta'
  const miTexto = m.texto.trim()

  const desde = new Date(m.creado_en).getTime() - 60_000
  const candidatos = r.cuerpo.messages.filter(
    (z: Json) =>
      z?.direction === 'outgoing' &&
      typeof z.id === 'string' &&
      String(z.message ?? '').trim() === miTexto &&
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
