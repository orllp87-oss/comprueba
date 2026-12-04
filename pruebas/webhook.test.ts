import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  admin, conversacionDe, entrar, escenarioNuevo, eventoRecibido, eventoSaliente, limpiar, mensajesDe,
  unico, USUARIOS, webhook, type Escenario, type Sesion,
} from './ayuda'

/**
 * Webhook de Zernio (PRD 4, 6 y 12.2): firma válida e inválida, evento repetido,
 * mensaje antes que la conversación y cada tipo de evento de estado.
 */
const CUENTA = unico('cta-webhook')
let dueno: Sesion
let agente: Sesion
let e: Escenario

beforeAll(async () => {
  dueno = await entrar(USUARIOS.dueno)
  agente = await entrar(USUARIOS.agente1)
  e = escenarioNuevo(dueno.negocioId, CUENTA)
})
afterAll(() => limpiar(CUENTA))

describe('firma', () => {
  it('rechaza con 401 una firma inválida y no guarda nada', async () => {
    const evento = eventoRecibido(e, 'No debería guardarse')
    const respuesta = await webhook(evento, 'f'.repeat(64))
    expect(respuesta.estado).toBe(401)

    const { data: guardado } = await admin.from('eventos_zernio').select('id_evento').eq('id_evento', evento.id)
    expect(guardado).toEqual([])
    expect(await conversacionDe(e)).toBeNull()
  })

  it('rechaza un evento sin firma y uno firmado con otro secreto', async () => {
    const evento = eventoRecibido(e, 'Tampoco')
    expect((await webhook(evento, '')).estado).toBe(401)
    const { firmar } = await import('./ayuda')
    expect((await webhook(evento, firmar(JSON.stringify(evento), 'otro-secreto'))).estado).toBe(401)
    expect(await conversacionDe(e)).toBeNull()
  })
})

describe('mensaje del cliente (message.received)', () => {
  const primero = unico('wamid')
  let idEvento: string

  it('crea al vuelo la conversación y el contacto (el mensaje llega antes que su conversación)', async () => {
    const evento = eventoRecibido(e, 'Hola, quiero información', { mensajeId: primero })
    idEvento = evento.id
    const respuesta = await webhook(evento)
    expect(respuesta.estado).toBe(200)

    const conversacion = await conversacionDe(e)
    expect(conversacion).toMatchObject({ estado: 'abierta', agente_id: null, no_leidos: 1, plataforma: 'whatsapp', ultimo_texto: 'Hola, quiero información' })
    expect(conversacion.contacto).toMatchObject({ nombre: e.nombre, telefono: `+${e.telefono}` })

    const mensajes = await mensajesDe(conversacion.id)
    expect(mensajes).toHaveLength(1)
    expect(mensajes[0]).toMatchObject({ direccion: 'entrante', texto: 'Hola, quiero información', zernio_message_id: primero })

    // El evento quedó registrado como procesado
    const { data: registro } = await admin.from('eventos_zernio').select('*').eq('id_evento', idEvento).single()
    expect(registro.procesado_en).not.toBeNull()
    expect(registro.error).toBeNull()
    expect(registro.negocio_id).toBe(dueno.negocioId)
  })

  it('avisa a la Dueña y a los agentes de la conversación nueva sin asignar', async () => {
    const conversacion = await conversacionDe(e)
    const { data: avisos } = await admin.from('notificaciones').select('usuario_id, titulo').eq('enlace', `/conversaciones/${conversacion.id}`)
    const usuarios = (avisos ?? []).map((a) => a.usuario_id)
    expect(usuarios).toContain(dueno.usuarioId)
    expect(usuarios).toContain(agente.usuarioId)
    expect(avisos?.[0].titulo).toBe('Conversación nueva sin asignar')
  })

  it('ignora un evento repetido: no duplica el mensaje', async () => {
    const repetido = eventoRecibido(e, 'Hola, quiero información', { id: idEvento, mensajeId: primero })
    const respuesta = await webhook(repetido)
    expect(respuesta.estado).toBe(200)
    expect(respuesta.cuerpo.repetido).toBe(true)

    // El mismo mensaje con OTRO id de evento tampoco se duplica
    expect((await webhook(eventoRecibido(e, 'Hola, quiero información', { mensajeId: primero }))).estado).toBe(200)

    const conversacion = await conversacionDe(e)
    expect(await mensajesDe(conversacion.id)).toHaveLength(1)
    expect(conversacion.no_leidos).toBe(1)
  })

  it('no duplica el contacto cuando el mismo cliente escribe otra vez por el mismo canal', async () => {
    await webhook(eventoRecibido(e, '¿Siguen ahí?'))
    // Incluso en una conversación distinta del mismo canal
    const otra = { ...e, conversacion: unico('conv') }
    await webhook(eventoRecibido(otra, 'Les escribo de nuevo'))

    const { data: identidades } = await admin.from('contacto_identidades').select('contacto_id').eq('id_en_plataforma', e.telefono)
    expect(identidades).toHaveLength(1)
    const [a, b] = [await conversacionDe(e), await conversacionDe(otra)]
    expect(b.contacto_id).toBe(a.contacto_id)
    expect(a.no_leidos).toBe(2)
  })

  it('conversation.started después del mensaje no crea otra conversación', async () => {
    const antes = await conversacionDe(e)
    const respuesta = await webhook({
      id: unico('evt'), event: 'conversation.started', timestamp: new Date().toISOString(), startedAt: new Date().toISOString(),
      profiles: [{ id: 'p', externalId: e.negocioId }],
      account: { id: e.cuenta, accountId: e.cuenta, platform: 'whatsapp', username: 'x' },
      conversation: { id: e.conversacion, platformConversationId: e.conversacion, platform: 'whatsapp', participantId: e.telefono, participantName: e.nombre, status: 'active', adAttribution: null },
    })
    expect(respuesta.estado).toBe(200)
    const { count } = await admin.from('conversaciones').select('id', { count: 'exact', head: true }).eq('zernio_conversation_id', e.conversacion)
    expect(count).toBe(1)
    expect((await conversacionDe(e)).id).toBe(antes.id)
  })

  it('guarda los adjuntos y marca los mensajes sin texto (sticker y reacción)', async () => {
    await webhook(eventoRecibido(e, null, { adjuntos: [{ type: 'image', url: 'https://cdn.ejemplo.test/foto.jpg', mimeType: 'image/jpeg' }] }))
    await webhook(eventoRecibido(e, null, { adjuntos: [{ type: 'sticker', url: 'https://cdn.ejemplo.test/s.webp' }] }))
    let conversacion = await conversacionDe(e)
    expect(conversacion.ultimo_texto).toBe('Sticker')

    await webhook({
      id: unico('evt'), event: 'reaction.received', timestamp: new Date().toISOString(),
      profiles: [{ id: 'p', externalId: e.negocioId }],
      account: { id: e.cuenta, accountId: e.cuenta, platform: 'whatsapp', username: 'x' },
      conversation: { id: 'i', platformConversationId: e.conversacion, participantId: e.telefono, participantName: e.nombre, status: 'active' },
      reaction: { emoji: '👍', action: 'added', platformMessageId: 'wamid.x', sender: { id: e.telefono, name: e.nombre }, reactedAt: new Date().toISOString() },
    })
    conversacion = await conversacionDe(e)
    expect(conversacion.ultimo_texto).toBe('Reaccionó con 👍')

    const mensajes = await mensajesDe(conversacion.id)
    const foto = mensajes.find((m) => m.adjuntos[0]?.tipo === 'image')
    expect(foto.adjuntos[0]).toMatchObject({ tipo: 'image', url: 'https://cdn.ejemplo.test/foto.jpg', mime: 'image/jpeg' })
    expect(foto.texto).toBeNull()
  })
})

describe('estados del mensaje del negocio', () => {
  const id = unico('wamid-out')
  const texto = 'Mensaje enviado desde el celular del negocio'
  const estadoActual = async () => {
    const conversacion = await conversacionDe(e)
    return (await mensajesDe(conversacion.id)).filter((m) => m.zernio_message_id === id)
  }

  it('message.sent guarda el mensaje saliente como enviado', async () => {
    expect((await webhook(eventoSaliente(e, 'sent', id, texto))).estado).toBe(200)
    const [m] = await estadoActual()
    expect(m).toMatchObject({ direccion: 'saliente', estado: 'enviado', texto, autor_id: null })
  })

  it('message.delivered lo pasa a entregado', async () => {
    await webhook(eventoSaliente(e, 'delivered', id, texto))
    expect((await estadoActual())[0].estado).toBe('entregado')
  })

  it('message.read lo pasa a leído, y un "entregado" tardío no lo hace retroceder', async () => {
    await webhook(eventoSaliente(e, 'read', id, texto))
    expect((await estadoActual())[0].estado).toBe('leido')
    await webhook(eventoSaliente(e, 'delivered', id, texto))
    const filas = await estadoActual()
    expect(filas).toHaveLength(1)
    expect(filas[0].estado).toBe('leido')
  })

  it('message.failed marca el mensaje como fallido con el motivo', async () => {
    const otro = unico('wamid-out')
    await webhook(eventoSaliente(e, 'sent', otro, 'Este va a fallar'))
    await webhook(eventoSaliente(e, 'failed', otro, 'Este va a fallar', { code: 131026, title: 'Message undeliverable', message: 'El número no tiene WhatsApp', explanation: null }))
    const conversacion = await conversacionDe(e)
    const m = (await mensajesDe(conversacion.id)).find((x) => x.zernio_message_id === otro)
    expect(m).toMatchObject({ estado: 'fallo', error: 'El número no tiene WhatsApp' })
  })

  it('un evento de estado para un mensaje desconocido lo crea con ese estado (llegó antes que message.sent)', async () => {
    const nuevo = unico('wamid-out')
    await webhook(eventoSaliente(e, 'delivered', nuevo, 'Llegó primero el entregado'))
    await webhook(eventoSaliente(e, 'sent', nuevo, 'Llegó primero el entregado'))
    const conversacion = await conversacionDe(e)
    const filas = (await mensajesDe(conversacion.id)).filter((x) => x.zernio_message_id === nuevo)
    expect(filas).toHaveLength(1)
    expect(filas[0].estado).toBe('entregado')
  })
})

describe('cerrar y reabrir', () => {
  it('si el cliente vuelve a escribir, la conversación se reabre sola con el mismo agente', async () => {
    const conversacion = await conversacionDe(e)
    await agente.db.rpc('tomar_conversacion', { p_conversacion: conversacion.id })
    const cerrar = await agente.db.rpc('cerrar_conversacion', { p_conversacion: conversacion.id })
    expect(cerrar.error).toBeNull()
    expect((await conversacionDe(e)).estado).toBe('cerrada')

    await webhook(eventoRecibido(e, 'Hola de nuevo'))
    const reabierta = await conversacionDe(e)
    expect(reabierta).toMatchObject({ estado: 'abierta', agente_id: agente.usuarioId, cerrada_en: null, no_leidos: 1 })

    // El aviso del mensaje nuevo le llega al agente asignado
    const { data: avisos } = await admin.from('notificaciones').select('titulo').eq('usuario_id', agente.usuarioId).eq('enlace', `/conversaciones/${conversacion.id}`).eq('leida', false)
    expect((avisos ?? []).some((a) => a.titulo === `Mensaje nuevo de ${e.nombre}`)).toBe(true)
  })
})

describe('cuentas', () => {
  it('account.disconnected deja el canal como desconectado y avisa a la Dueña', async () => {
    const respuesta = await webhook({
      id: unico('evt'), event: 'account.disconnected', timestamp: new Date().toISOString(),
      profiles: [{ id: 'p', externalId: e.negocioId }],
      account: { accountId: e.cuenta, profileId: 'p', platform: 'whatsapp', username: 'x', displayName: 'WhatsApp de prueba', disconnectionType: 'unintentional', reason: 'Token expirado' },
    })
    expect(respuesta.estado).toBe(200)
    const { data: canal } = await admin.from('canales').select('estado').eq('zernio_account_id', e.cuenta).single()
    expect(canal.estado).toBe('desconectado')

    const { data: avisos } = await admin.from('notificaciones').select('usuario_id').eq('titulo', 'Un canal se desconectó').eq('enlace', '/canales')
    const usuarios = (avisos ?? []).map((a) => a.usuario_id)
    expect(usuarios).toContain(dueno.usuarioId)
    expect(usuarios).not.toContain(agente.usuarioId)
    await admin.from('notificaciones').delete().eq('titulo', 'Un canal se desconectó')
  })

  it('account.connected lo vuelve a dejar conectado', async () => {
    await webhook({
      id: unico('evt'), event: 'account.connected', timestamp: new Date().toISOString(),
      profiles: [{ id: 'p', externalId: e.negocioId }],
      account: { accountId: e.cuenta, profileId: 'p', platform: 'whatsapp', username: 'x', displayName: 'WhatsApp de prueba' },
    })
    const { data: canal } = await admin.from('canales').select('estado').eq('zernio_account_id', e.cuenta).single()
    expect(canal.estado).toBe('conectado')
  })

  it('un evento de un negocio desconocido queda guardado con su error y no rompe nada', async () => {
    const evento = { ...eventoRecibido({ ...e, cuenta: unico('cta-ajena') }, 'Hola'), profiles: [{ id: 'p', externalId: null }] }
    expect((await webhook(evento)).estado).toBe(200)
    const { data } = await admin.from('eventos_zernio').select('procesado_en, error').eq('id_evento', evento.id).single()
    expect(data.procesado_en).toBeNull()
    expect(data.error).toMatch(/negocio/)
    await admin.from('eventos_zernio').delete().eq('id_evento', evento.id)
  })
})
