import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  admin, entrar, funcion, limpiar, SECRETO_CRON, unico, URL_SUPABASE, USUARIOS, zernioFalso, type Sesion,
} from './ayuda'

/**
 * Respaldo de cada 15 minutos (PRD 4 y 6): si el webhook se cae un rato,
 * los mensajes perdidos se recuperan sin duplicar nada. También la pantalla Canales.
 */
const CUENTA = unico('cta-respaldo')
const CONVERSACION = unico('conv-respaldo')
let dueno: Sesion
let agente: Sesion

const respaldo = async (secreto = SECRETO_CRON) => {
  const r = await fetch(`${URL_SUPABASE}/functions/v1/zernio-respaldo`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-cron-secret': secreto },
    body: JSON.stringify({ negocio_id: dueno.negocioId }),
  })
  return { estado: r.status, cuerpo: await r.json().catch(() => null) }
}
const hace = (minutos: number) => new Date(Date.now() - minutos * 60_000).toISOString()

beforeAll(async () => {
  dueno = await entrar(USUARIOS.dueno)
  agente = await entrar(USUARIOS.agente1)
  await zernioFalso.reiniciar()
  await zernioFalso.preparar({
    cuentas: [{ _id: CUENTA, platform: 'whatsapp', profileId: `perfil-${dueno.negocioId}`, username: '593900000001', displayName: 'WhatsApp respaldo', conectada: true }],
  })
})
afterAll(async () => {
  await limpiar(CUENTA)
  await admin.from('integracion_zernio').delete().eq('negocio_id', dueno.negocioId)
  await admin.from('notificaciones').delete().eq('enlace', '/canales')
  await zernioFalso.reiniciar()
})

describe('pantalla Canales', () => {
  it('estado: la llave responde y se muestra la dirección del webhook', async () => {
    const r = await funcion(dueno, 'zernio-canales', { accion: 'estado', negocio_id: dueno.negocioId })
    expect(r.estado).toBe(200)
    expect(r.cuerpo).toMatchObject({ llave_configurada: true, secreto_webhook_configurado: true, api: { ok: true } })
    expect(r.cuerpo.url_webhook).toMatch(/\/functions\/v1\/zernio-webhook$/)
    expect(r.cuerpo.integracion.llave_verificada_en).toBeTruthy()
  })

  it('sincronizar: crea el perfil con externalId = id del negocio y trae las cuentas conectadas', async () => {
    const r = await funcion(dueno, 'zernio-canales', { accion: 'sincronizar', negocio_id: dueno.negocioId })
    expect(r.estado).toBe(200)

    const perfil = (await zernioFalso.estado()).registro.find((p: { ruta: string }) => p.ruta === '/profiles')
    expect(perfil.cuerpo.externalId).toBe(dueno.negocioId)

    const { data: canal } = await admin.from('canales').select('*').eq('zernio_account_id', CUENTA).single()
    expect(canal).toMatchObject({ plataforma: 'whatsapp', nombre: 'WhatsApp respaldo', estado: 'conectado', es_demo: false, negocio_id: dueno.negocioId })
  })

  it('conectar: devuelve el enlace oficial de Zernio', async () => {
    const r = await funcion(dueno, 'zernio-canales', { accion: 'conectar', negocio_id: dueno.negocioId, plataforma: 'instagram' })
    expect(r.estado).toBe(200)
    expect(r.cuerpo.url).toContain('/oauth/instagram')
    expect(r.cuerpo.url).toContain(`profileId=perfil-${dueno.negocioId}`)
  })

  it('un agente no puede usar esta función', async () => {
    const r = await funcion(agente, 'zernio-canales', { accion: 'estado', negocio_id: dueno.negocioId })
    expect(r.estado).toBe(403)
  })
})

describe('respaldo', () => {
  it('rechaza una llamada sin el secreto correcto', async () => {
    expect((await respaldo('otro')).estado).toBe(401)
  })

  it('recupera los mensajes que el webhook no entregó', async () => {
    await zernioFalso.preparar({
      conversaciones: [{ id: CONVERSACION, accountId: CUENTA, platform: 'whatsapp', participantId: '593987000111', participantName: 'Cliente Perdido', updatedAt: hace(1) }],
      mensajes: [
        { id: 'wamid.r1', conversationId: CONVERSACION, accountId: CUENTA, platform: 'whatsapp', message: 'Hola, ¿están atendiendo?', direction: 'incoming', senderId: '593987000111', senderName: 'Cliente Perdido', createdAt: hace(30), attachments: [] },
        { id: 'wamid.r2', conversationId: CONVERSACION, accountId: CUENTA, platform: 'whatsapp', message: 'Sí, cuéntanos', direction: 'outgoing', createdAt: hace(25), deliveryStatus: 'read', attachments: [] },
        { id: 'wamid.r3', conversationId: CONVERSACION, accountId: CUENTA, platform: 'whatsapp', message: null, direction: 'incoming', senderId: '593987000111', senderName: 'Cliente Perdido', createdAt: hace(20), attachments: [{ type: 'image', url: 'https://cdn.ejemplo.test/a.jpg', mimeType: 'image/jpeg' }] },
      ],
    })

    const r = await respaldo()
    expect(r.estado).toBe(200)
    expect(r.cuerpo).toMatchObject({ negocios: 1, mensajes_recuperados: 3, errores: [] })

    const { data: conversacion } = await admin.from('conversaciones').select('*, contacto:contactos(nombre, telefono)').eq('zernio_conversation_id', CONVERSACION).single()
    expect(conversacion).toMatchObject({ estado: 'abierta', no_leidos: 2, ultimo_texto: 'Foto' })
    expect(conversacion.contacto).toMatchObject({ nombre: 'Cliente Perdido', telefono: '+593987000111' })

    const { data: mensajes } = await admin.from('mensajes').select('zernio_message_id, direccion, estado, texto').eq('conversacion_id', conversacion.id).order('creado_en')
    expect(mensajes).toEqual([
      { zernio_message_id: 'wamid.r1', direccion: 'entrante', estado: 'entregado', texto: 'Hola, ¿están atendiendo?' },
      { zernio_message_id: 'wamid.r2', direccion: 'saliente', estado: 'leido', texto: 'Sí, cuéntanos' },
      { zernio_message_id: 'wamid.r3', direccion: 'entrante', estado: 'entregado', texto: null },
    ])
  })

  it('al repetirse no duplica nada', async () => {
    const r = await respaldo()
    expect(r.cuerpo.mensajes_recuperados).toBe(0)
    const { count } = await admin.from('mensajes').select('id', { count: 'exact', head: true }).like('zernio_message_id', 'wamid.r%')
    expect(count).toBe(3)
  })

  it('si Zernio no pudo consultar una cuenta (meta.accountsFailed), avisa a la Dueña', async () => {
    await zernioFalso.preparar({ cuentasConFalla: [{ accountId: CUENTA, accountUsername: '593900000001', platform: 'whatsapp', error: 'Token expired', code: 'token_expired' }] })
    await respaldo()
    const { data: avisos } = await admin.from('notificaciones').select('usuario_id, mensaje').eq('titulo', 'Zernio no pudo revisar un canal')
    expect(avisos?.map((a) => a.usuario_id)).toEqual([dueno.usuarioId])
    expect(avisos?.[0].mensaje).toContain('Token expired')
  })

  it('una cuenta que Zernio reporta desconectada queda "Desconectada" y avisa a la Dueña', async () => {
    await zernioFalso.reiniciar()
    await zernioFalso.preparar({
      cuentas: [{ _id: CUENTA, platform: 'whatsapp', profileId: `perfil-${dueno.negocioId}`, username: '593900000001', displayName: 'WhatsApp respaldo', conectada: false }],
    })
    await respaldo()
    const { data: canal } = await admin.from('canales').select('estado').eq('zernio_account_id', CUENTA).single()
    expect(canal.estado).toBe('desconectado')
    const { data: avisos } = await admin.from('notificaciones').select('usuario_id').eq('titulo', 'Un canal se desconectó')
    expect(avisos?.map((a) => a.usuario_id)).toEqual([dueno.usuarioId])
  })
})
