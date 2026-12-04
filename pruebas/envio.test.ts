import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import {
  admin, conversacionDe, entrar, escenarioNuevo, esperar, eventoRecibido, eventoSaliente, funcion, limpiar,
  mensajesDe, unico, USUARIOS, webhook, zernioFalso, type Escenario, type Sesion,
} from './ayuda'

/**
 * Envío de mensajes (PRD 4, 6 y 12.3): idempotencia, error 500 sin duplicar,
 * 429 con espera, PLATFORM_LIMITATION y ventana de 24 horas de WhatsApp.
 * Zernio se reemplaza por el "Zernio falso" (pruebas/zernio-falso.ts).
 */
const CUENTA = unico('cta-envio')
let dueno: Sesion
let agente: Sesion
let e: Escenario
let conversacionId: number

/** Envíos (POST) que recibió el Zernio falso. */
const envios = async () => (await zernioFalso.estado()).registro.filter((r: { metodo: string; ruta: string }) => r.metodo === 'POST' && r.ruta.endsWith('/messages'))
const salidos = async () => (await zernioFalso.estado()).mensajes.filter((m: { direction: string }) => m.direction === 'outgoing')
const enviar = (sesion: Sesion, texto: string, clave = randomUUID()) =>
  funcion(sesion, 'zernio-enviar', { accion: 'enviar', conversacion_id: conversacionId, texto, clave })

beforeAll(async () => {
  dueno = await entrar(USUARIOS.dueno)
  agente = await entrar(USUARIOS.agente1)
  e = escenarioNuevo(dueno.negocioId, CUENTA)
  await webhook(eventoRecibido(e, 'Hola, ¿me ayudan?'))
  conversacionId = (await conversacionDe(e)).id
})
beforeEach(() => zernioFalso.reiniciar())
afterAll(() => limpiar(CUENTA))

describe('envío normal', () => {
  it('envía por Zernio con Idempotency-Key, guarda el id y asigna la conversación a quien responde', async () => {
    const r = await enviar(agente, 'Claro, con gusto te ayudo')
    expect(r.estado).toBe(200)
    expect(r.cuerpo.mensaje).toMatchObject({ estado: 'enviado', direccion: 'saliente', autor_id: agente.usuarioId, texto: 'Claro, con gusto te ayudo' })
    expect(r.cuerpo.mensaje.zernio_message_id).toMatch(/^wamid\.falso/)

    const [pedido] = await envios()
    expect(pedido.ruta).toBe(`/inbox/conversations/${e.conversacion}/messages`)
    expect(pedido.cuerpo).toEqual({ accountId: CUENTA, message: 'Claro, con gusto te ayudo' })
    expect(pedido.idempotencia).toBeTruthy()

    const conversacion = await conversacionDe(e)
    expect(conversacion).toMatchObject({ agente_id: agente.usuarioId, no_leidos: 0, ultimo_texto: 'Claro, con gusto te ayudo' })
  })

  it('los avisos de Zernio (sent, delivered, read) actualizan el mismo mensaje, sin duplicarlo', async () => {
    const r = await enviar(agente, 'Te confirmo en un momento')
    const id = r.cuerpo.mensaje.zernio_message_id
    await webhook(eventoSaliente(e, 'sent', id, 'Te confirmo en un momento'))
    await webhook(eventoSaliente(e, 'delivered', id, 'Te confirmo en un momento'))
    let filas = (await mensajesDe(conversacionId)).filter((m) => m.zernio_message_id === id)
    expect(filas).toHaveLength(1)
    expect(filas[0]).toMatchObject({ estado: 'entregado', autor_id: agente.usuarioId })

    await webhook(eventoSaliente(e, 'read', id, 'Te confirmo en un momento'))
    filas = (await mensajesDe(conversacionId)).filter((m) => m.zernio_message_id === id)
    expect(filas[0].estado).toBe('leido')
  })

  it('dos personas responden a la vez: salen los dos mensajes', async () => {
    const [a, b] = await Promise.all([enviar(dueno, 'Respuesta de la Dueña'), enviar(agente, 'Respuesta del agente')])
    expect(a.cuerpo.mensaje.estado).toBe('enviado')
    expect(b.cuerpo.mensaje.estado).toBe('enviado')
    expect(await salidos()).toHaveLength(2)
  })
})

describe('idempotencia', () => {
  it('la misma clave dos veces crea y envía un solo mensaje', async () => {
    const clave = randomUUID()
    const primero = await enviar(agente, 'Solo debe salir una vez', clave)
    const segundo = await enviar(agente, 'Solo debe salir una vez', clave)
    expect(segundo.estado).toBe(200)
    expect(segundo.cuerpo.mensaje.id).toBe(primero.cuerpo.mensaje.id)

    expect(await envios()).toHaveLength(1)
    expect(await salidos()).toHaveLength(1)
    const filas = (await mensajesDe(conversacionId)).filter((m) => m.texto === 'Solo debe salir una vez')
    expect(filas).toHaveLength(1)
  })

  it('la misma clave dos veces AL MISMO TIEMPO tampoco duplica', async () => {
    const clave = randomUUID()
    const [a, b] = await Promise.all([enviar(agente, 'Doble clic', clave), enviar(agente, 'Doble clic', clave)])
    expect([a.estado, b.estado].every((x) => x === 200 || x === 400)).toBe(true)
    expect(await salidos()).toHaveLength(1)
    const filas = (await mensajesDe(conversacionId)).filter((m) => m.texto === 'Doble clic')
    expect(filas).toHaveLength(1)
    await esperar(async () => (await mensajesDe(conversacionId)).find((m) => m.texto === 'Doble clic' && m.estado === 'enviado'))
  })
})

describe('error 500 de Zernio', () => {
  it('si el mensaje SÍ salió, lo detecta consultando y no lo envía otra vez', async () => {
    await zernioFalso.preparar({ forzadas: [{ estado: 500, entregarIgual: true }] })
    const r = await enviar(agente, 'Salió aunque Zernio dio error')
    expect(r.cuerpo.mensaje.estado).toBe('enviado')
    expect(r.cuerpo.mensaje.zernio_message_id).toMatch(/^wamid\.falso/)
    expect(await envios()).toHaveLength(1) // no hubo reintento a ciegas
    expect(await salidos()).toHaveLength(1)
  })

  it('si NO salió, queda como fallido (sin reintento automático) y avisa a quien lo escribió', async () => {
    await zernioFalso.preparar({ forzadas: [{ estado: 500 }] })
    const r = await enviar(agente, 'Este no salió')
    expect(r.cuerpo.mensaje).toMatchObject({ estado: 'fallo' })
    expect(r.cuerpo.mensaje.error).toMatch(/no salió/)
    expect(await envios()).toHaveLength(1)
    expect(await salidos()).toHaveLength(0)

    const { data: avisos } = await admin.from('notificaciones').select('titulo').eq('usuario_id', agente.usuarioId).eq('enlace', `/conversaciones/${conversacionId}`)
    expect((avisos ?? []).some((a) => a.titulo === 'No se pudo enviar tu mensaje')).toBe(true)

    // "Reintentar": consulta primero y, como no había salido, lo envía una sola vez
    const reintento = await funcion(agente, 'zernio-enviar', { accion: 'reintentar', mensaje_id: r.cuerpo.mensaje.id })
    expect(reintento.cuerpo.mensaje).toMatchObject({ id: r.cuerpo.mensaje.id, estado: 'enviado', error: null })
    expect(await salidos()).toHaveLength(1)
  })

  it('reintentar un mensaje que en realidad ya había salido no lo duplica', async () => {
    // 502: Zernio dice que pudo haber llegado. La primera consulta todavía no lo ve...
    await zernioFalso.preparar({ forzadas: [{ estado: 502, cuerpo: { error: 'Upstream', type: 'platform_error', code: 'platform_api_error' } }] })
    const r = await enviar(agente, 'Llegó con retraso')
    expect(r.cuerpo.mensaje.estado).toBe('fallo')
    // ...pero después aparece en la plataforma
    await zernioFalso.preparar({
      mensajes: [{ id: 'wamid.tardio', conversationId: e.conversacion, accountId: CUENTA, platform: 'whatsapp', message: 'Llegó con retraso', direction: 'outgoing', createdAt: new Date().toISOString(), deliveryStatus: 'delivered', attachments: [] }],
    })
    const reintento = await funcion(agente, 'zernio-enviar', { accion: 'reintentar', mensaje_id: r.cuerpo.mensaje.id })
    expect(reintento.cuerpo.mensaje).toMatchObject({ estado: 'entregado', zernio_message_id: 'wamid.tardio' })
    expect(await envios()).toHaveLength(1) // el reintento no volvió a enviar
  })
})

describe('límite de Zernio (429)', () => {
  it('espera lo que indica Retry-After y reintenta con la misma clave', async () => {
    await zernioFalso.preparar({
      forzadas: [{ estado: 429, cabeceras: { 'Retry-After': '2' }, cuerpo: { error: 'Rate limit exceeded. Please retry after 2 seconds.', details: { currentCount: 601, limit: 600, retryAfterSeconds: 2 } } }],
    })
    const inicio = Date.now()
    const r = await enviar(agente, 'Después de esperar')
    const duracion = Date.now() - inicio

    expect(r.cuerpo.mensaje.estado).toBe('enviado')
    expect(duracion).toBeGreaterThanOrEqual(2000)
    const pedidos = await envios()
    expect(pedidos).toHaveLength(2)
    expect(pedidos[0].idempotencia).toBe(pedidos[1].idempotencia)
    expect(await salidos()).toHaveLength(1)
  })
})

describe('la plataforma no permite algo', () => {
  it('400 con PLATFORM_LIMITATION: el agente ve el motivo', async () => {
    await zernioFalso.preparar({
      forzadas: [{ estado: 400, cuerpo: { error: 'This platform does not support this message type', type: 'invalid_request_error', code: 'PLATFORM_LIMITATION' } }],
    })
    const r = await enviar(agente, 'No permitido')
    expect(r.cuerpo.mensaje.estado).toBe('fallo')
    expect(r.cuerpo.mensaje.error).toBe('La plataforma no permite esto: This platform does not support this message type')
    expect(await envios()).toHaveLength(1)
  })
})

describe('ventana de 24 horas de WhatsApp', () => {
  it('pasadas 24 horas no deja enviar texto libre y explica por qué', async () => {
    const hace25h = new Date(Date.now() - 25 * 3600_000).toISOString()
    await admin.from('conversaciones').update({ ultimo_entrante_en: hace25h }).eq('id', conversacionId)

    const antes = (await mensajesDe(conversacionId)).length
    const r = await enviar(agente, 'Fuera de la ventana')
    expect(r.estado).toBe(400)
    expect(r.cuerpo.error).toBe('Pasaron más de 24 horas. WhatsApp solo permite plantillas aprobadas (disponible en la versión 2).')
    expect(r.cuerpo.codigo).toBe('ventana_cerrada')
    expect(await mensajesDe(conversacionId)).toHaveLength(antes)
    expect(await envios()).toHaveLength(0)

    // Cuando el cliente vuelve a escribir, la ventana se abre otra vez
    await webhook(eventoRecibido(e, 'Sigo interesado'))
    expect((await enviar(agente, 'Qué bueno, seguimos')).cuerpo.mensaje.estado).toBe('enviado')
  })
})

describe('conversación cerrada y textos no válidos', () => {
  it('no envía un mensaje vacío', async () => {
    const r = await enviar(agente, '   ')
    expect(r.estado).toBe(400)
    expect(await envios()).toHaveLength(0)
  })

  it('una conversación cerrada hay que reabrirla para responder', async () => {
    await agente.db.rpc('cerrar_conversacion', { p_conversacion: conversacionId })
    const r = await enviar(agente, 'No debería salir')
    expect(r.estado).toBe(400)
    expect(r.cuerpo.error).toMatch(/Reábrela/)
    await agente.db.rpc('reabrir_conversacion', { p_conversacion: conversacionId })
    expect((await enviar(agente, 'Ahora sí')).cuerpo.mensaje.estado).toBe('enviado')
  })
})
