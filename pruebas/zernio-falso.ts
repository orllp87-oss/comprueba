import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'

/**
 * "Zernio falso" para las pruebas automáticas.
 *
 * Imita las rutas de la API de Zernio que usa el CRM (mismas rutas, campos y
 * códigos de la documentación oficial) para probar el envío y el respaldo sin
 * una cuenta real. Las pruebas lo controlan con las rutas /__control/...
 */

export const PUERTO = 54390
export const LLAVE = 'sk_prueba_local'

type Mensaje = {
  id: string
  conversationId: string
  accountId: string
  platform: string
  message: string | null
  direction: 'incoming' | 'outgoing'
  senderId?: string
  senderName?: string
  createdAt: string
  deliveryStatus?: string
  attachments: unknown[]
}

type Conversacion = {
  id: string
  accountId: string
  platform: string
  participantId: string
  participantName: string
  updatedAt: string
}

/** Respuesta forzada para el próximo envío. */
type Forzada = { estado: number; cuerpo?: unknown; cabeceras?: Record<string, string>; entregarIgual?: boolean }

type Estado = {
  cuentas: { _id: string; platform: string; profileId: string; username: string; displayName: string; conectada: boolean }[]
  conversaciones: Conversacion[]
  mensajes: Mensaje[]
  forzadas: Forzada[]
  cuentasConFalla: { accountId: string; accountUsername: string; platform: string; error: string; code: string }[]
  /** Respuestas ya dadas por cada Idempotency-Key */
  idempotencia: Record<string, { estado: number; cuerpo: unknown }>
  registro: { metodo: string; ruta: string; consulta: Record<string, string>; cuerpo: unknown; idempotencia: string | null }[]
  /** "IA falsa": lo que le pidieron, si debe fallar y un texto fijo para responder */
  ia: { pedidos: { system: string; pedido: string; imagenes: number }[]; falla: boolean; respuesta: string | null }
  /** Audios que se pidieron transcribir a la "OpenAI falsa" */
  transcripciones: number
  /** Avisos (webhooks) que envió el CRM a "otra app": cuerpo tal como llegó y cabeceras */
  avisos: { crudo: string; cabeceras: Record<string, string>; cuerpo: unknown }[]
  /** Plantillas de WhatsApp que devuelve GET /whatsapp/templates */
  plantillas: unknown[]
  /** Envíos masivos creados con POST /broadcasts */
  campanas: { id: string; status: string; phones: string[]; cuerpo: unknown }[]
}

/** Texto con el que responde la "IA falsa". */
export const RESPUESTA_IA = 'Respuesta de la IA de prueba'

/** Texto que devuelve la "OpenAI falsa" al transcribir un audio. */
export const TRANSCRIPCION = 'Quiero una torta para el sábado'

const vacio = (): Estado => ({
  cuentas: [], conversaciones: [], mensajes: [], forzadas: [], cuentasConFalla: [], idempotencia: {}, registro: [],
  ia: { pedidos: [], falla: false, respuesta: null },
  plantillas: [], campanas: [], transcripciones: 0, avisos: [],
})

let estado = vacio()

async function leerCuerpo(req: IncomingMessage): Promise<unknown> {
  const partes: Buffer[] = []
  for await (const parte of req) partes.push(parte as Buffer)
  const texto = Buffer.concat(partes).toString('utf8')
  // Se guarda también tal como llegó, para comprobar firmas
  ;(req as IncomingMessage & { crudo?: string }).crudo = texto
  try {
    return texto ? JSON.parse(texto) : null
  } catch {
    return null
  }
}

function responder(res: ServerResponse, codigo: number, cuerpo: unknown, cabeceras: Record<string, string> = {}) {
  res.writeHead(codigo, { 'Content-Type': 'application/json', ...cabeceras })
  res.end(JSON.stringify(cuerpo))
}

async function atender(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? '/', `http://localhost:${PUERTO}`)
  const ruta = url.pathname
  const metodo = req.method ?? 'GET'
  const cuerpo = (await leerCuerpo(req)) as Record<string, unknown> | null
  const consulta = Object.fromEntries(url.searchParams)

  // ---------- Control (solo para las pruebas) ----------
  if (ruta === '/__control/reiniciar') {
    estado = vacio()
    return responder(res, 200, { ok: true })
  }
  if (ruta === '/__control/preparar') {
    const datos = (cuerpo ?? {}) as Partial<Estado>
    for (const clave of ['cuentas', 'conversaciones', 'mensajes', 'forzadas', 'cuentasConFalla'] as const) {
      // deno-lint-ignore no-explicit-any
      if (Array.isArray(datos[clave])) (estado[clave] as any[]).push(...(datos[clave] as any[]))
    }
    return responder(res, 200, { ok: true })
  }
  if (ruta === '/__control/estado') {
    return responder(res, 200, estado)
  }
  if (ruta === '/__control/ia-falla') {
    estado.ia.falla = Boolean(cuerpo?.falla)
    return responder(res, 200, { ok: true })
  }
  if (ruta === '/__control/ia-respuesta') {
    estado.ia.respuesta = typeof cuerpo?.texto === 'string' ? cuerpo.texto : null
    return responder(res, 200, { ok: true })
  }
  if (ruta === '/__control/plantillas') {
    estado.plantillas = Array.isArray(cuerpo?.plantillas) ? cuerpo.plantillas : []
    return responder(res, 200, { ok: true })
  }

  // ---------- "IA falsa": imita POST /v1/messages de Anthropic ----------
  // Las funciones la usan en las pruebas porque pruebas/funciones.env define
  // ANTHROPIC_BASE_URL apuntando aquí. No es la API real.
  if (metodo === 'POST' && ruta === '/ia/v1/messages') {
    // deno-lint-ignore no-explicit-any
    const pedido = cuerpo as any
    // El contenido llega como bloques: las fotos (image) y el texto del pedido
    const bloques = pedido?.messages?.[0]?.content
    const lista = Array.isArray(bloques) ? bloques : [{ type: 'text', text: String(bloques ?? '') }]
    estado.ia.pedidos.push({
      system: String(pedido?.system ?? ''),
      // deno-lint-ignore no-explicit-any
      pedido: lista.filter((b: any) => b?.type === 'text').map((b: any) => b.text).join('\n'),
      // deno-lint-ignore no-explicit-any
      imagenes: lista.filter((b: any) => b?.type === 'image' && b.source?.type === 'base64' && b.source.data).length,
    })
    if (estado.ia.falla) {
      return responder(res, 401, { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } })
    }
    return responder(res, 200, {
      id: 'msg_prueba', type: 'message', role: 'assistant', model: pedido?.model ?? 'prueba',
      content: [{ type: 'text', text: estado.ia.respuesta ?? RESPUESTA_IA }],
      stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 },
    })
  }

  // ---------- "Otra app": recibe los avisos del módulo Conexiones ----------
  if (metodo === 'POST' && ruta === '/otra-app/avisos') {
    estado.avisos.push({
      crudo: (req as IncomingMessage & { crudo?: string }).crudo ?? '',
      cabeceras: Object.fromEntries(Object.entries(req.headers).map(([k, v]) => [k, String(v)])),
      cuerpo,
    })
    return consulta.falla ? responder(res, 500, { error: 'La otra app falló' }) : responder(res, 200, { ok: true })
  }

  // ---------- "OpenAI falsa": transcripción de audios (POST /v1/audio/transcriptions) ----------
  if (metodo === 'POST' && ruta === '/openai/v1/audio/transcriptions') {
    estado.transcripciones++
    return responder(res, 200, { text: TRANSCRIPCION })
  }

  // ---------- API ----------
  if (!ruta.startsWith('/api/v1/')) return responder(res, 404, { error: 'Ruta no encontrada' })
  const api = ruta.slice('/api/v1'.length)
  const idempotencia = (req.headers['idempotency-key'] as string | undefined) ?? null
  estado.registro.push({ metodo, ruta: api, consulta, cuerpo, idempotencia })

  if (req.headers.authorization !== `Bearer ${LLAVE}`) {
    return responder(res, 401, { error: 'Invalid API key', type: 'authentication_error', code: 'invalid_credentials' })
  }

  // Archivos que envían los clientes (fotos y audios): contenido mínimo, con su tipo
  const archivo = api.match(/^\/archivo\/[^/]+\.(png|ogg)$/)
  if (metodo === 'GET' && archivo) {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
    res.writeHead(200, { 'Content-Type': archivo[1] === 'png' ? 'image/png' : 'audio/ogg' })
    return res.end(archivo[1] === 'png' ? png : Buffer.from('OggS-audio-de-prueba'))
  }

  if (metodo === 'POST' && api === '/profiles') {
    return responder(res, 201, { message: 'Profile created', profile: { _id: `perfil-${cuerpo?.externalId}`, name: cuerpo?.name, externalId: cuerpo?.externalId } })
  }
  if (metodo === 'GET' && api === '/accounts/health') {
    return responder(res, 200, { summary: { total: estado.cuentas.length, healthy: estado.cuentas.length, warning: 0, error: 0, needsReconnect: 0 }, accounts: [] })
  }
  if (metodo === 'GET' && api === '/accounts') {
    const cuentas = estado.cuentas.filter(
      (c) => (!consulta.profileId || c.profileId === consulta.profileId) && (consulta.status === 'disconnected' ? !c.conectada : c.conectada),
    )
    return responder(res, 200, {
      accounts: cuentas.map((c) => ({ ...c, isActive: c.conectada, needsReconnection: !c.conectada, conectada: undefined })),
      hasAnalyticsAccess: false,
    })
  }
  // Telegram se conecta con un código que se envía al bot (no con una página)
  if (api === '/connect/telegram' && metodo === 'GET') {
    return responder(res, 200, { code: 'ZRN-123456', expiresIn: 900, botUsername: 'ZernioBot', instructions: ['Agrega el bot a tu chat', 'Envíale el código'] })
  }
  if (api === '/connect/telegram' && metodo === 'PATCH') {
    return responder(res, 200, { status: consulta.code === 'ZRN-123456' ? 'connected' : 'expired' })
  }
  const conectar = api.match(/^\/connect\/([a-z]+)$/)
  if (metodo === 'GET' && conectar) {
    return responder(res, 200, { authUrl: `https://zernio.example/oauth/${conectar[1]}?profileId=${consulta.profileId}&redirect=${encodeURIComponent(consulta.redirect_url ?? '')}` })
  }

  if (metodo === 'GET' && api === '/inbox/conversations') {
    return responder(res, 200, {
      data: estado.conversaciones.map((c) => ({ ...c, status: 'active', lastMessage: null, unreadCount: 0, participantPicture: null })),
      pagination: { hasMore: false, nextCursor: null },
      sync: { nextUpdatedSince: new Date().toISOString() },
      meta: { accountsQueried: estado.cuentas.length, accountsFailed: estado.cuentasConFalla.length, failedAccounts: estado.cuentasConFalla, lastUpdated: new Date().toISOString() },
    })
  }

  // ---------- Plantillas de WhatsApp ----------
  if (metodo === 'GET' && api === '/whatsapp/templates') {
    return responder(res, 200, { success: true, templates: estado.plantillas })
  }

  // ---------- Envíos masivos (campañas) ----------
  if (metodo === 'POST' && api === '/broadcasts') {
    const campana = { id: `bc-${estado.campanas.length + 1}`, status: 'draft', phones: [] as string[], cuerpo }
    estado.campanas.push(campana)
    return responder(res, 200, { success: true, broadcast: { id: campana.id, name: cuerpo?.name, platform: cuerpo?.platform, accountId: cuerpo?.accountId, status: 'draft' } })
  }
  const campana = api.match(/^\/broadcasts\/([^/]+)(\/recipients|\/send)?$/)
  if (campana) {
    const actual = estado.campanas.find((c) => c.id === decodeURIComponent(campana[1]))
    if (!actual) return responder(res, 404, { error: 'Broadcast not found' })
    if (metodo === 'POST' && campana[2] === '/recipients') {
      actual.phones.push(...((cuerpo?.phones as string[]) ?? []))
      return responder(res, 200, { success: true, added: cuerpo?.phones?.length ?? 0, skipped: 0 })
    }
    if (metodo === 'POST' && campana[2] === '/send') {
      const forzada = estado.forzadas.shift()
      if (forzada) {
        if (forzada.entregarIgual) actual.status = 'sending'
        return responder(res, forzada.estado, forzada.cuerpo ?? { error: 'Forced error', type: 'api_error', code: 'internal_error' })
      }
      if (actual.status !== 'draft') return responder(res, 400, { error: `Cannot send broadcast in ${actual.status} status` })
      actual.status = 'sending'
      return responder(res, 200, { success: true, status: 'sending', sent: actual.phones.length, failed: 0, recipientCount: actual.phones.length })
    }
    if (metodo === 'GET' && !campana[2]) {
      const total = actual.phones.length
      const enviada = actual.status !== 'draft'
      if (enviada) actual.status = 'completed'
      return responder(res, 200, {
        success: true,
        broadcast: { id: actual.id, status: actual.status, recipientCount: total, sentCount: 0, deliveredCount: enviada ? total : 0, readCount: 0, failedCount: 0 },
      })
    }
  }

  const leida = api.match(/^\/inbox\/conversations\/([^/]+)\/read$/)
  if (metodo === 'POST' && leida) {
    return responder(res, 200, { success: true, markedCount: 0 })
  }

  const mensajes = api.match(/^\/inbox\/conversations\/([^/]+)\/messages$/)
  if (mensajes) {
    const conversacionId = decodeURIComponent(mensajes[1])

    if (metodo === 'GET') {
      const lista = estado.mensajes
        .filter((m) => m.conversationId === conversacionId)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      if (consulta.sortOrder === 'desc') lista.reverse()
      return responder(res, 200, {
        status: 'success',
        messages: lista.slice(0, Number(consulta.limit) || 100),
        pagination: { hasMore: false, nextCursor: null },
        sortOrderApplied: consulta.sortOrder === 'desc' ? 'desc' : 'asc',
      })
    }

    if (metodo === 'POST') {
      // Misma Idempotency-Key: se devuelve la respuesta original (solo se guardan las 2xx)
      if (idempotencia && estado.idempotencia[idempotencia]) {
        const previa = estado.idempotencia[idempotencia]
        return responder(res, previa.estado, previa.cuerpo, { 'Idempotent-Replayed': 'true' })
      }

      const entregar = () => {
        const id = `wamid.falso-${estado.mensajes.length + 1}-${Date.now()}`
        estado.mensajes.push({
          id, conversationId: conversacionId, accountId: String(cuerpo?.accountId ?? ''), platform: 'whatsapp',
          message: String(cuerpo?.message ?? ''), direction: 'outgoing', createdAt: new Date().toISOString(),
          deliveryStatus: 'sent', attachments: [],
        })
        return id
      }

      const forzada = estado.forzadas.shift()
      if (forzada) {
        if (forzada.entregarIgual) entregar()
        return responder(res, forzada.estado, forzada.cuerpo ?? { error: 'Forced error', type: 'api_error', code: 'internal_error' }, forzada.cabeceras)
      }

      const id = entregar()
      const respuesta = { success: true, data: { messageId: id, conversationId: conversacionId } }
      if (idempotencia) estado.idempotencia[idempotencia] = { estado: 200, cuerpo: respuesta }
      return responder(res, 200, respuesta)
    }
  }

  return responder(res, 404, { error: 'Not found', type: 'not_found' })
}

/** Enciende el Zernio falso. */
export function encender(): Promise<Server> {
  return new Promise((listo, fallo) => {
    const servidor = createServer((req, res) => {
      atender(req, res).catch((error) => responder(res, 500, { error: String(error) }))
    })
    servidor.once('error', fallo)
    servidor.listen(PUERTO, '0.0.0.0', () => listo(servidor))
  })
}
