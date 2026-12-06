/**
 * ============================================================
 *  Código compartido: conexión con Zernio
 * ============================================================
 *  Lo usan las funciones zernio-webhook, zernio-enviar, zernio-canales,
 *  zernio-respaldo y zernio-adjunto. La llave de Zernio vive en los "secrets"
 *  de Supabase y NUNCA llega al navegador.
 *
 *  Todo lo de Zernio sale de su documentación oficial (https://docs.zernio.com):
 *    • Base de la API:  https://zernio.com/api/v1  (Authorization: Bearer <llave>)
 *    • POST /profiles                      -> crear el perfil del negocio (externalId)
 *    • GET  /accounts                      -> cuentas conectadas
 *    • GET  /connect/{platform}            -> enlace para conectar una cuenta
 *    • GET  /inbox/conversations           -> conversaciones (respaldo)
 *    • GET  /inbox/conversations/{id}/messages
 *    • POST /inbox/conversations/{id}/messages  (Idempotency-Key)
 *    • POST /inbox/conversations/{id}/read
 *    • GET  /whatsapp/templates            -> plantillas aprobadas por Meta
 *    • POST /broadcasts, /broadcasts/{id}/recipients, /broadcasts/{id}/send  -> campañas
 *
 *  Secrets:
 *    ZERNIO_API_KEY         llave de la API (empieza con sk_)
 *    ZERNIO_WEBHOOK_SECRET  secreto con el que Zernio firma los webhooks
 *    ZERNIO_API_URL         (opcional) otra dirección de la API; se usa en las pruebas
 * ============================================================
 */

/** Dirección de la API de Zernio. */
export const ZERNIO_URL = (Deno.env.get('ZERNIO_API_URL') || 'https://zernio.com/api/v1').replace(/\/+$/, '')

/** Llave de la API (vacía si todavía no se configuró). */
export const ZERNIO_LLAVE = Deno.env.get('ZERNIO_API_KEY') || ''

/**
 * Canales incluidos, con el identificador que usa Zernio (X es `twitter`).
 * Para agregar otro: revisa en docs.zernio.com que su bandeja lo soporte y agrégalo
 * aquí, en la migración de canales y en src/config.ts (canalesNombres).
 */
export const PLATAFORMAS = ['whatsapp', 'instagram', 'facebook', 'telegram', 'twitter', 'tiktok', 'bluesky']

/** Cliente de Supabase con la llave de servicio (solo lo que usamos aquí). */
export type Admin = {
  // deno-lint-ignore no-explicit-any
  rpc: (funcion: string, argumentos?: Record<string, unknown>) => PromiseLike<{ data: any; error: { message: string; code?: string } | null }>
  // deno-lint-ignore no-explicit-any
  from: (tabla: string) => any
  /** Depósito de archivos (adjuntos que envía el equipo). */
  // deno-lint-ignore no-explicit-any
  storage: { from: (deposito: string) => any }
}

// deno-lint-ignore no-explicit-any
type Json = any

export type Respuesta = {
  /** Código HTTP (0 si no hubo respuesta: sin conexión o tiempo agotado). */
  estado: number
  cuerpo: Json
  cabeceras: Headers | null
}

type Opciones = {
  consulta?: Record<string, string | number | undefined | null>
  cuerpo?: unknown
  cabeceras?: Record<string, string>
  /** Si Zernio responde 429, esperar lo que indique Retry-After y reintentar. */
  esperarLimite?: boolean
  /** Máximo de segundos que se puede esperar en total por el límite. */
  esperaMaxima?: number
}

const dormir = (ms: number) => new Promise((listo) => setTimeout(listo, ms))

/**
 * Llama a la API de Zernio.
 * Con `esperarLimite`, ante un 429 (límite de solicitudes por minuto) espera
 * lo que indique la cabecera Retry-After y vuelve a intentar con la MISMA
 * petición (misma Idempotency-Key), como pide la documentación.
 */
export async function zernio(metodo: string, ruta: string, opciones: Opciones = {}): Promise<Respuesta> {
  const url = new URL(ZERNIO_URL + ruta)
  for (const [clave, valor] of Object.entries(opciones.consulta ?? {})) {
    if (valor !== undefined && valor !== null && valor !== '') url.searchParams.set(clave, String(valor))
  }

  let esperado = 0
  const esperaMaxima = opciones.esperaMaxima ?? 60

  for (let intento = 0; ; intento++) {
    let respuesta: Response
    try {
      respuesta = await fetch(url, {
        method: metodo,
        headers: {
          Authorization: `Bearer ${ZERNIO_LLAVE}`,
          ...(opciones.cuerpo !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...opciones.cabeceras,
        },
        body: opciones.cuerpo !== undefined ? JSON.stringify(opciones.cuerpo) : undefined,
        signal: AbortSignal.timeout(30_000),
      })
    } catch (error) {
      console.error(`Zernio no respondió (${metodo} ${ruta}):`, (error as Error).message)
      return { estado: 0, cuerpo: null, cabeceras: null }
    }

    const cuerpo = await respuesta.json().catch(() => null)

    if (respuesta.status === 429 && opciones.esperarLimite && intento < 3) {
      const segundos = Math.max(
        1,
        Number(respuesta.headers.get('Retry-After')) || Number(cuerpo?.details?.retryAfterSeconds) || 5,
      )
      if (esperado + segundos <= esperaMaxima) {
        esperado += segundos
        await dormir(segundos * 1000)
        continue
      }
    }
    return { estado: respuesta.status, cuerpo, cabeceras: respuesta.headers }
  }
}

/** Mensaje de error legible a partir de la respuesta de Zernio. */
export function motivoDeError(r: Respuesta): string {
  const texto = typeof r.cuerpo?.error === 'string' ? r.cuerpo.error : ''
  const codigo = typeof r.cuerpo?.code === 'string' ? r.cuerpo.code : ''
  if (r.estado === 0) return 'No se pudo conectar con Zernio.'
  if (r.estado === 401) return 'La llave de Zernio no es válida. Revisa ZERNIO_API_KEY en los secrets de Supabase.'
  if (r.estado === 402) return 'Tu plan de Zernio no permite esta acción. Revisa tu cuenta en Zernio.'
  // WhatsApp fuera de las 24 horas (Meta 131047): solo acepta plantillas
  if (Number(r.cuerpo?.platformError?.code) === 131047) return 'Pasaron más de 24 horas. WhatsApp solo permite enviar una plantilla aprobada.'
  if (codigo === 'attachment_fetch_failed') return 'La plataforma no pudo descargar el archivo. Vuelve a adjuntarlo.'
  if (codigo === 'PLATFORM_LIMITATION') return `La plataforma no permite esto${texto ? `: ${texto}` : '.'}`
  if (codigo === 'platform_api_error') return `La plataforma rechazó el mensaje${texto ? `: ${texto}` : '.'}`
  if (codigo === 'not_thread_owner') return 'Otra aplicación tiene el control de este chat en Meta. Revisa la configuración de la página.'
  if (r.estado === 429) return 'Zernio está recibiendo demasiadas solicitudes. Espera un momento y vuelve a intentar.'
  return texto || `Zernio respondió con un error (${r.estado}).`
}

// ---------------------------------------------------------------
// Adjuntos y estados
// ---------------------------------------------------------------

/** Adjuntos de Zernio -> formato que guarda el CRM: [{ tipo, url, mime, nombre }]. */
export function adjuntosDeZernio(lista: unknown): Json[] {
  if (!Array.isArray(lista)) return []
  return lista
    .filter((a) => a && typeof a === 'object')
    .slice(0, 20)
    .map((a: Json) => ({
      tipo: typeof a.type === 'string' ? a.type : 'file',
      url: typeof a.url === 'string' ? a.url : null,
      ...(typeof a.mimeType === 'string' ? { mime: a.mimeType } : {}),
      ...(typeof a.filename === 'string' ? { nombre: a.filename } : {}),
    }))
}

/** deliveryStatus de la API de Zernio -> estado del CRM. */
export function estadoDeEntrega(valor: unknown): 'enviado' | 'entregado' | 'leido' | 'fallo' {
  if (valor === 'delivered') return 'entregado'
  if (valor === 'read' || valor === 'played') return 'leido'
  if (valor === 'failed') return 'fallo'
  return 'enviado'
}

const texto = (valor: unknown) => (typeof valor === 'string' && valor.trim() ? valor : null)

// ---------------------------------------------------------------
// Eventos (webhooks)
// ---------------------------------------------------------------

/** Datos que identifican de qué negocio es un evento. */
export function origenDelEvento(evento: Json): { externalId: string | null; cuenta: string | null } {
  const perfiles = Array.isArray(evento?.profiles) ? evento.profiles : []
  const externalId = perfiles.map((p: Json) => texto(p?.externalId)).find(Boolean) ?? null
  const cuenta = texto(evento?.account?.accountId) ?? texto(evento?.account?.id)
  return { externalId, cuenta }
}

/**
 * Procesa un evento de Zernio ya verificado y guardado.
 * Devuelve un texto corto con lo que hizo (para los logs).
 *
 * Campos usados (documentación de Zernio -> Webhooks -> Inbox):
 *   message.platformMessageId          id del mensaje en la plataforma
 *   conversation.platformConversationId id de la conversación (el mismo `id` de la API)
 *   account.accountId, account.platform, account.displayName / username
 *   message.sender { id, name, username, phoneNumber }, message.text, attachments, sentAt
 */
export async function procesarEvento(
  admin: Admin,
  negocio: string | null,
  evento: Json,
  /** Se llama cuando el evento guardó un mensaje NUEVO del cliente (para que la IA responda). */
  alRecibir?: (conversacionId: number, mensajeId: number) => void,
): Promise<string> {
  const tipo = String(evento?.event ?? '')
  if (evento?.test === true) return 'evento de prueba'
  if (!negocio) throw new Error('No se pudo saber a qué negocio pertenece el evento (perfil sin externalId y cuenta desconocida).')

  const cuenta = evento.account ?? {}
  const idCuenta = texto(cuenta.accountId) ?? texto(cuenta.id)

  // --- Cuentas conectadas o desconectadas ---
  if (tipo === 'account.connected' || tipo === 'account.disconnected') {
    await llamar(admin, 'zernio_cuenta_estado', {
      p_negocio: negocio,
      p_cuenta: idCuenta,
      p_plataforma: texto(cuenta.platform),
      p_nombre: texto(cuenta.displayName) ?? texto(cuenta.username),
      p_conectada: tipo === 'account.connected',
    })
    return tipo
  }

  const conversacion = evento.conversation ?? {}
  const mensaje = evento.message ?? {}
  const plataforma = texto(mensaje.platform) ?? texto(conversacion.platform) ?? texto(cuenta.platform)
  if (!plataforma || !PLATAFORMAS.includes(plataforma)) return `plataforma no incluida (${plataforma ?? 'sin dato'})`

  const base = {
    negocio,
    cuenta: idCuenta,
    plataforma,
    cuenta_nombre: texto(cuenta.displayName) ?? texto(cuenta.username),
    conversacion: texto(conversacion.platformConversationId) ?? texto(conversacion.id) ?? texto(mensaje.conversationId),
    participante_id: texto(conversacion.participantId),
    participante_nombre: texto(conversacion.participantName),
    participante_usuario: texto(conversacion.participantUsername),
  }

  // --- Conversación nueva ---
  if (tipo === 'conversation.started') {
    await llamar(admin, 'zernio_conversacion_iniciada', { p: base })
    return tipo
  }

  // --- Reacción del cliente a un mensaje ---
  if (tipo === 'reaction.received') {
    const reaccion = evento.reaction ?? {}
    if (reaccion.action !== 'added') return 'reacción quitada (se ignora)'
    await llamar(admin, 'zernio_mensaje_entrante', {
      p: {
        ...base,
        participante_id: texto(reaccion.sender?.id) ?? base.participante_id,
        participante_nombre: texto(reaccion.sender?.name) ?? base.participante_nombre,
        participante_usuario: texto(reaccion.sender?.username) ?? base.participante_usuario,
        telefono: texto(reaccion.sender?.phoneNumber),
        mensaje_id: `reaccion:${reaccion.platformMessageId}:${reaccion.sender?.id ?? ''}:${reaccion.emoji ?? ''}`,
        adjuntos: [{ tipo: 'reaction', emoji: texto(reaccion.emoji) ?? '' }],
        fecha: texto(reaccion.reactedAt),
        reaccion: true,
      },
    })
    return tipo
  }

  if (!tipo.startsWith('message.')) return `evento no usado (${tipo})`

  const datosMensaje = {
    ...base,
    mensaje_id: texto(mensaje.platformMessageId) ?? texto(mensaje.id),
    texto: texto(mensaje.text),
    adjuntos: adjuntosDeZernio(mensaje.attachments),
    fecha: texto(mensaje.sentAt),
  }

  // --- Mensaje del cliente ---
  if (tipo === 'message.received' && mensaje.direction !== 'outgoing') {
    const guardado = await llamar(admin, 'zernio_mensaje_entrante', {
      p: {
        ...datosMensaje,
        participante_id: texto(mensaje.sender?.id) ?? base.participante_id,
        participante_nombre: texto(mensaje.sender?.name) ?? base.participante_nombre,
        participante_usuario: texto(mensaje.sender?.username) ?? base.participante_usuario,
        telefono: texto(mensaje.sender?.phoneNumber),
      },
    })
    if (guardado?.nuevo && guardado.mensaje_id) alRecibir?.(guardado.conversacion_id, guardado.mensaje_id)
    return tipo
  }

  // --- Mensaje del negocio y sus estados ---
  const estados: Record<string, string> = {
    'message.received': 'enviado',
    'message.sent': 'enviado',
    'message.delivered': 'entregado',
    'message.read': 'leido',
    'message.played': 'leido',
    'message.failed': 'fallo',
  }
  const estado = estados[tipo]
  if (!estado) return `evento no usado (${tipo})`

  const error = evento.error ?? null
  await llamar(admin, 'zernio_mensaje_saliente', {
    p: {
      ...datosMensaje,
      // En los eventos de estado, `fecha` es cuándo se envió el mensaje (no cuándo cambió el estado)
      estado,
      error: error ? texto(error.explanation) ?? texto(error.message) ?? texto(error.title) : null,
    },
  })
  return tipo
}

/** Llama a una función SQL y lanza un error si falla. */
export async function llamar(admin: Admin, funcion: string, argumentos?: Record<string, unknown>): Promise<Json> {
  const { data, error } = await admin.rpc(funcion, argumentos)
  if (error) throw new Error(`${funcion}: ${error.message}`)
  return data
}

// ---------------------------------------------------------------
// Perfil y cuentas del negocio
// ---------------------------------------------------------------

/**
 * Devuelve el id del perfil de Zernio del negocio; si no existe, lo crea con
 * externalId = id del negocio (así los webhooks dicen de qué negocio son).
 */
export async function asegurarPerfil(admin: Admin, negocioId: string): Promise<string> {
  const { data: guardado } = await admin
    .from('integracion_zernio')
    .select('zernio_profile_id')
    .eq('negocio_id', negocioId)
    .maybeSingle()
  if (guardado?.zernio_profile_id) return guardado.zernio_profile_id

  const { data: negocio } = await admin.from('negocios').select('nombre').eq('id', negocioId).maybeSingle()
  // El nombre del perfil debe ser único en Zernio: le agregamos el inicio del id
  const nombre = `${String(negocio?.nombre ?? 'Negocio').slice(0, 60)} · ${negocioId.slice(0, 8)}`

  let perfilId: string | null = null
  const creado = await zernio('POST', '/profiles', {
    cuerpo: { name: nombre, externalId: negocioId },
    cabeceras: { 'Idempotency-Key': `perfil-${negocioId}` },
    esperarLimite: true,
  })

  if (creado.estado === 201 || creado.estado === 200) {
    perfilId = texto(creado.cuerpo?.profile?._id)
  } else if (creado.estado === 409 && creado.cuerpo?.code === 'profile_external_id_conflict') {
    // Ya existía un perfil con este externalId: es el de este negocio
    perfilId = texto(creado.cuerpo?.details?.existingProfileId)
    if (!perfilId) {
      const lista = await zernio('GET', '/profiles', { consulta: { externalId: negocioId }, esperarLimite: true })
      perfilId = texto(lista.cuerpo?.profiles?.[0]?._id)
    }
  }

  if (!perfilId) throw new Error(motivoDeError(creado))

  await llamar(admin, 'zernio_guardar_integracion', { p_negocio: negocioId, p_datos: { zernio_profile_id: perfilId } })
  return perfilId
}

/**
 * Copia a la tabla `canales` las cuentas del perfil en Zernio.
 * Usa el filtro documentado `status=connected|disconnected` de GET /accounts.
 * Si una cuenta pasa a desconectada, la base de datos avisa al Dueño.
 */
export async function sincronizarCuentas(admin: Admin, negocioId: string, perfilId: string): Promise<void> {
  const vistas = new Set<string>()

  for (const estado of ['connected', 'disconnected'] as const) {
    const r = await zernio('GET', '/accounts', { consulta: { profileId: perfilId, status: estado }, esperarLimite: true })
    if (r.estado !== 200 || !Array.isArray(r.cuerpo?.accounts)) throw new Error(motivoDeError(r))

    for (const cuenta of r.cuerpo.accounts) {
      const id = texto(cuenta?._id)
      if (!id || !PLATAFORMAS.includes(cuenta.platform)) continue
      vistas.add(id)
      await llamar(admin, 'zernio_cuenta_estado', {
        p_negocio: negocioId,
        p_cuenta: id,
        p_plataforma: cuenta.platform,
        p_nombre: texto(cuenta.displayName) ?? texto(cuenta.username),
        p_conectada: estado === 'connected',
      })
    }
  }

  // Cuentas que el CRM conocía y Zernio ya no lista: quedan como desconectadas
  const { data: conocidas } = await admin
    .from('canales')
    .select('zernio_account_id, plataforma, estado')
    .eq('negocio_id', negocioId)
    .eq('es_demo', false)
  for (const canal of conocidas ?? []) {
    if (!vistas.has(canal.zernio_account_id) && canal.estado === 'conectado') {
      await llamar(admin, 'zernio_cuenta_estado', {
        p_negocio: negocioId,
        p_cuenta: canal.zernio_account_id,
        p_plataforma: canal.plataforma,
        p_nombre: null,
        p_conectada: false,
      })
    }
  }
}
