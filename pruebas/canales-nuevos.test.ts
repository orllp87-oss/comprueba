import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  admin, conversacionDe, entrar, escenarioNuevo, eventoRecibido, funcion, limpiar, mensajesDe, unico, USUARIOS, webhook, zernioFalso,
  type Escenario, type Sesion,
} from './ayuda'

/**
 * Canales nuevos: Telegram, X (twitter), TikTok y Bluesky.
 *  - los mensajes llegan por el mismo webhook y quedan con su canal;
 *  - se puede responder (TikTok, solo dentro de 48 horas);
 *  - cada canal se conecta como indica la documentación de Zernio.
 */
const NUEVOS = ['telegram', 'twitter', 'tiktok', 'bluesky'] as const
let dueno: Sesion
const escenarios: Record<string, Escenario> = {}

/** El mismo evento de siempre, pero de otro canal. */
function evento(e: Escenario, plataforma: string, texto: string) {
  const ev = eventoRecibido(e, texto)
  return { ...ev, account: { ...ev.account, platform: plataforma }, message: { ...ev.message, platform: plataforma } }
}

beforeAll(async () => {
  dueno = await entrar(USUARIOS.dueno)
  await zernioFalso.reiniciar()
  for (const p of NUEVOS) escenarios[p] = escenarioNuevo(dueno.negocioId, unico(`cuenta-${p}`))
})
afterAll(async () => {
  for (const p of NUEVOS) await limpiar(escenarios[p].cuenta)
})

describe('mensajes de los canales nuevos', () => {
  it.each(NUEVOS)('%s: el mensaje llega a la bandeja con su canal y se puede responder', async (plataforma) => {
    const e = escenarios[plataforma]
    expect((await webhook(evento(e, plataforma, `Hola desde ${plataforma}`))).estado).toBe(200)
    const conversacion = await conversacionDe(e)
    expect(conversacion).toMatchObject({ plataforma, estado: 'abierta', no_leidos: 1 })
    const { data: canal } = await admin.from('canales').select('plataforma, es_demo').eq('zernio_account_id', e.cuenta).single()
    expect(canal).toMatchObject({ plataforma, es_demo: false })

    const r = await funcion(dueno, 'zernio-enviar', { accion: 'enviar', conversacion_id: conversacion.id, texto: 'Con gusto te ayudo', clave: randomUUID() })
    expect(r.estado).toBe(200)
    expect(r.cuerpo.mensaje).toMatchObject({ estado: 'enviado', direccion: 'saliente' })
    expect(await mensajesDe(conversacion.id)).toHaveLength(2)
  })

  it('un canal que la app no incluye se ignora sin romper nada', async () => {
    const e = escenarioNuevo(dueno.negocioId, unico('cuenta-linkedin'))
    expect((await webhook(evento(e, 'linkedin', 'Hola'))).estado).toBe(200)
    expect(await conversacionDe(e)).toBeNull()
  })
})

describe('ventana para responder', () => {
  it('TikTok: pasadas 48 horas ya no deja responder', async () => {
    const conversacion = await conversacionDe(escenarios.tiktok)
    await admin.from('conversaciones').update({ ultimo_entrante_en: new Date(Date.now() - 49 * 3600_000).toISOString() }).eq('id', conversacion.id)
    const r = await funcion(dueno, 'zernio-enviar', { accion: 'enviar', conversacion_id: conversacion.id, texto: 'Hola de nuevo', clave: randomUUID() })
    expect(r.estado).toBe(400)
    expect(r.cuerpo.codigo).toBe('ventana_cerrada')
    expect(r.cuerpo.error).toMatch(/TikTok solo permite responder dentro de las 48 horas/)
  })

  it('TikTok: no más de 10 respuestas después de cada mensaje del cliente', async () => {
    const conversacion = await conversacionDe(escenarios.tiktok)
    const hace = new Date(Date.now() - 3600_000).toISOString()
    await admin.from('conversaciones').update({ ultimo_entrante_en: hace }).eq('id', conversacion.id)
    await admin.from('mensajes').insert(
      Array.from({ length: 10 }, (_, i) => ({ negocio_id: dueno.negocioId, conversacion_id: conversacion.id, direccion: 'saliente', texto: `Respuesta ${i}`, estado: 'enviado' })),
    )
    const r = await funcion(dueno, 'zernio-enviar', { accion: 'enviar', conversacion_id: conversacion.id, texto: 'Una más', clave: randomUUID() })
    expect(r.estado).toBe(400)
    expect(r.cuerpo.error).toMatch(/hasta 10 respuestas/)
  })

  it('Telegram no tiene ventana: se puede responder aunque pasen días', async () => {
    const conversacion = await conversacionDe(escenarios.telegram)
    await admin.from('conversaciones').update({ ultimo_entrante_en: new Date(Date.now() - 10 * 24 * 3600_000).toISOString() }).eq('id', conversacion.id)
    const r = await funcion(dueno, 'zernio-enviar', { accion: 'enviar', conversacion_id: conversacion.id, texto: 'Seguimos atentos', clave: randomUUID() })
    expect(r.estado).toBe(200)
    expect(r.cuerpo.mensaje.estado).toBe('enviado')
  })
})

describe('conectar los canales nuevos', () => {
  it('X y TikTok usan la página de conexión de Zernio', async () => {
    for (const plataforma of ['twitter', 'tiktok']) {
      const r = await funcion(dueno, 'zernio-canales', { accion: 'conectar', negocio_id: dueno.negocioId, plataforma })
      expect(r.estado).toBe(200)
      expect(r.cuerpo.url).toContain(`/oauth/${plataforma}`)
    }
  })

  it('Telegram entrega un código para el bot y luego confirma la conexión', async () => {
    const r = await funcion(dueno, 'zernio-canales', { accion: 'conectar', negocio_id: dueno.negocioId, plataforma: 'telegram' })
    expect(r.estado).toBe(200)
    expect(r.cuerpo.telegram).toMatchObject({ codigo: 'ZRN-123456', bot: 'ZernioBot', minutos: 15 })
    expect(r.cuerpo.telegram.instrucciones).toHaveLength(2)

    const listo = await funcion(dueno, 'zernio-canales', { accion: 'telegram_revisar', negocio_id: dueno.negocioId, codigo: 'ZRN-123456' })
    expect(listo.cuerpo.estado).toBe('connected')
    const vencido = await funcion(dueno, 'zernio-canales', { accion: 'telegram_revisar', negocio_id: dueno.negocioId, codigo: 'otro' })
    expect(vencido.cuerpo.estado).toBe('expired')
  })

  it('Bluesky explica que se conecta desde el panel de Zernio', async () => {
    const r = await funcion(dueno, 'zernio-canales', { accion: 'conectar', negocio_id: dueno.negocioId, plataforma: 'bluesky' })
    expect(r.estado).toBe(400)
    expect(r.cuerpo.codigo).toBe('desde_zernio')
  })

  it('un canal desconocido se rechaza, y un Agente no puede conectar nada', async () => {
    expect((await funcion(dueno, 'zernio-canales', { accion: 'conectar', negocio_id: dueno.negocioId, plataforma: 'linkedin' })).estado).toBe(400)
    const agente = await entrar(USUARIOS.agente1)
    expect((await funcion(agente, 'zernio-canales', { accion: 'conectar', negocio_id: dueno.negocioId, plataforma: 'telegram' })).estado).toBe(403)
  })
})

describe('modo demo', () => {
  it('trae un canal de prueba por cada red', async () => {
    expect((await dueno.db.rpc('activar_demo', { p_negocio: dueno.negocioId })).error).toBeNull()
    const { data } = await admin.from('canales').select('plataforma').eq('negocio_id', dueno.negocioId).eq('es_demo', true)
    expect((data ?? []).map((c) => c.plataforma).sort()).toEqual(['bluesky', 'facebook', 'instagram', 'telegram', 'tiktok', 'twitter', 'whatsapp'])
  })
})
