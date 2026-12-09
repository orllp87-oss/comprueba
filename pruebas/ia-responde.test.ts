import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  admin, conversacionDe, entrar, escenarioNuevo, esperar, eventoRecibido, funcion, limpiar, mensajesDe, unico, USUARIOS, webhook,
  zernioFalso, type Escenario, type Sesion,
} from './ayuda'
import { PUERTO, RESPUESTA_IA, TRANSCRIPCION } from './zernio-falso'

/**
 * La IA responde sola a los clientes:
 *  - apagada (como viene), no responde;
 *  - encendida, cada mensaje nuevo del cliente recibe UNA respuesta, enviada por Zernio;
 *  - si alguien pulsa "Detener IA", deja de responder esa conversación y queda con esa persona;
 *  - solo el Dueño puede encenderla o cambiar sus instrucciones.
 */
let dueno: Sesion
let agente: Sesion
let e: Escenario
const cuenta = unico('cuenta-ia')

const pausa = (ms: number) => new Promise((listo) => setTimeout(listo, ms))
const salientes = async (conversacionId: number) => (await mensajesDe(conversacionId)).filter((m) => m.direccion === 'saliente')

async function ajustar(activa: boolean) {
  const { error } = await dueno.db
    .from('ajustes_ia')
    .upsert({ negocio_id: dueno.negocioId, activa, instrucciones: 'Vendemos tortas. La torta para 10 personas cuesta $25.' })
  expect(error).toBeNull()
}

beforeAll(async () => {
  dueno = await entrar(USUARIOS.dueno)
  agente = await entrar(USUARIOS.agente1)
  e = escenarioNuevo(dueno.negocioId, cuenta)
  await zernioFalso.reiniciar()
})

afterAll(async () => {
  // Se deja apagada, como viene: si quedara encendida respondería en las demás pruebas
  const { error } = await admin.from('ajustes_ia').update({ activa: false, instrucciones: '', ultimo_error: null, ultimo_error_en: null }).eq('negocio_id', dueno.negocioId)
  expect(error).toBeNull()
  await limpiar(cuenta)
  await zernioFalso.reiniciar()
})

describe('la IA responde sola', () => {
  it('apagada: llega el mensaje y nadie responde', async () => {
    expect((await webhook(eventoRecibido(e, 'Hola, ¿tienen tortas?'))).estado).toBe(200)
    const conversacion = await esperar(() => conversacionDe(e))
    await pausa(1500)
    expect(await salientes(conversacion.id)).toHaveLength(0)
    expect(conversacion.ia_pausada).toBe(false)
  })

  it('encendida: responde con las instrucciones del negocio y lo envía por Zernio una sola vez', async () => {
    await ajustar(true)
    await webhook(eventoRecibido(e, '¿Cuánto cuesta la de 10 personas?'))
    const conversacion = await conversacionDe(e)
    const respuesta = await esperar(async () => (await salientes(conversacion.id)).find((m) => m.estado !== 'enviando'))

    expect(respuesta.texto).toBe(RESPUESTA_IA)
    expect(respuesta.es_ia).toBe(true)
    expect(respuesta.autor_id).toBeNull()
    expect(respuesta.estado).toBe('enviado')

    // La IA recibió las instrucciones del negocio y la conversación
    const { ia, registro } = await zernioFalso.estado()
    expect(ia.pedidos.at(-1).system).toContain('La torta para 10 personas cuesta $25')
    expect(ia.pedidos.at(-1).pedido).toContain('Cliente: ¿Cuánto cuesta la de 10 personas?')

    // Salió por Zernio exactamente una vez, y la conversación sigue sin asignar
    const envios = registro.filter((r: { metodo: string; ruta: string }) => r.metodo === 'POST' && r.ruta.endsWith('/messages'))
    expect(envios).toHaveLength(1)
    expect(envios[0].cuerpo.message).toBe(RESPUESTA_IA)
    expect((await conversacionDe(e)).agente_id).toBeNull()
  })

  it('el mismo evento repetido no genera otra respuesta', async () => {
    const conversacion = await conversacionDe(e)
    const evento = eventoRecibido(e, '¿Hacen envíos?')
    await webhook(evento)
    await esperar(async () => (await salientes(conversacion.id)).length === 2)
    await webhook(evento)
    await pausa(1500)
    expect(await salientes(conversacion.id)).toHaveLength(2)
  })

  it('las reacciones del cliente no se contestan', async () => {
    const conversacion = await conversacionDe(e)
    const { data } = await admin.rpc('zernio_mensaje_entrante', {
      p: {
        negocio: e.negocioId, cuenta: e.cuenta, plataforma: 'whatsapp', conversacion: e.conversacion, participante_id: e.telefono,
        mensaje_id: unico('reaccion'), adjuntos: [{ tipo: 'reaction', emoji: '👍' }], reaccion: true,
      },
    })
    expect(await admin.rpc('zernio_ia_contexto', { p_conversacion: conversacion.id, p_mensaje: data.mensaje_id }).then((r) => r.data)).toBeNull()
  })

  it('"Detener IA": deja de responder y la conversación queda con quien lo pidió; al reactivarla vuelve a responder', async () => {
    const conversacion = await conversacionDe(e)
    expect((await agente.db.rpc('pausar_ia', { p_conversacion: conversacion.id, p_pausar: true })).error).toBeNull()
    const pausada = await conversacionDe(e)
    expect(pausada.ia_pausada).toBe(true)
    expect(pausada.agente_id).toBe(agente.usuarioId)

    const antes = (await salientes(conversacion.id)).length
    await webhook(eventoRecibido(e, 'Quiero hablar con una persona'))
    await pausa(1500)
    expect(await salientes(conversacion.id)).toHaveLength(antes)

    expect((await agente.db.rpc('pausar_ia', { p_conversacion: conversacion.id, p_pausar: false })).error).toBeNull()
    await webhook(eventoRecibido(e, '¿Siguen ahí?'))
    await esperar(async () => (await salientes(conversacion.id)).length === antes + 1)
    // Reactivarla no le quita la conversación al agente
    expect((await conversacionDe(e)).agente_id).toBe(agente.usuarioId)
  })

  it('si la IA falla no se envía nada y el Dueño ve el motivo', async () => {
    const conversacion = await conversacionDe(e)
    const antes = (await salientes(conversacion.id)).length
    await zernioFalso.iaFalla(true)
    try {
      await webhook(eventoRecibido(e, '¿Qué sabores tienen?'))
      const ajustes = await esperar(async () => {
        const { data } = await dueno.db.from('ajustes_ia').select('ultimo_error').eq('negocio_id', dueno.negocioId).single()
        return data?.ultimo_error ? data : null
      })
      expect(ajustes.ultimo_error).toBe('La llave de la IA no es válida. Revísala en los secrets de Supabase.')
      expect(await salientes(conversacion.id)).toHaveLength(antes)
    } finally {
      await zernioFalso.iaFalla(false)
    }
  })
})

describe('permisos de la IA', () => {
  it('el Agente ve si está encendida, pero no puede encenderla ni cambiar las instrucciones', async () => {
    const { data } = await agente.db.from('ajustes_ia').select('activa').eq('negocio_id', agente.negocioId).single()
    expect(data?.activa).toBe(true)
    const cambio = await agente.db.from('ajustes_ia').update({ activa: false, instrucciones: 'otra cosa' }).eq('negocio_id', agente.negocioId).select()
    expect(cambio.data ?? []).toHaveLength(0)
    const { data: sigue } = await admin.from('ajustes_ia').select('activa').eq('negocio_id', agente.negocioId).single()
    expect(sigue?.activa).toBe(true)
  })

  it('un agente no puede detener la IA en una conversación ajena, ni otro negocio ver los ajustes', async () => {
    const agente2 = await entrar(USUARIOS.agente2)
    const conversacion = await conversacionDe(e) // asignada al agente 1
    expect((await agente2.db.rpc('pausar_ia', { p_conversacion: conversacion.id, p_pausar: true })).error).not.toBeNull()
    const otro = await entrar(USUARIOS.otro)
    expect((await otro.db.from('ajustes_ia').select('activa').eq('negocio_id', dueno.negocioId)).data ?? []).toHaveLength(0)
  })

  it('las funciones de la IA para el servidor no se pueden llamar desde el navegador', async () => {
    const conversacion = await conversacionDe(e)
    expect((await dueno.db.rpc('zernio_preparar_envio_ia', { p_conversacion: conversacion.id, p_mensaje: 1, p_texto: 'hola' })).error).not.toBeNull()
    expect((await dueno.db.rpc('zernio_ia_contexto', { p_conversacion: conversacion.id, p_mensaje: 1 })).error).not.toBeNull()
  })

  it('ia-responder solo sirve para conversaciones de demostración', async () => {
    const conversacion = await conversacionDe(e)
    expect((await funcion(dueno, 'ia-responder', { conversacion_id: conversacion.id })).estado).toBe(400)
    expect((await funcion({ ...dueno, token: 'no-es-un-token' }, 'ia-responder', { conversacion_id: conversacion.id })).estado).toBe(401)
  })

  it('mira las fotos del cliente y entiende sus audios (los transcribe y guarda el texto)', async () => {
    await ajustar(true)
    const otro = escenarioNuevo(dueno.negocioId, cuenta)
    // Dirección de los archivos tal como la ve el servidor (el Zernio falso)
    const archivo = (nombre: string) => `http://host.docker.internal:${PUERTO}/api/v1/archivo/${nombre}`
    await webhook(eventoRecibido(otro, null, { adjuntos: [{ type: 'audio', url: archivo('nota.ogg'), mimeType: 'audio/ogg' }] }))
    const conversacion = await esperar(() => conversacionDe(otro))
    await esperar(async () => (await salientes(conversacion.id)).find((m) => m.estado !== 'enviando'))

    // El audio llegó a la IA como texto y la transcripción quedó guardada en el mensaje
    const { ia, transcripciones } = await zernioFalso.estado()
    expect(ia.pedidos.at(-1).pedido).toContain(`[audio del cliente, transcrito: "${TRANSCRIPCION}"]`)
    const [entrante] = (await mensajesDe(conversacion.id)).filter((m) => m.direccion === 'entrante')
    expect(entrante.adjuntos[0].transcripcion).toBe(TRANSCRIPCION)

    // Una foto: va adjunta al pedido como imagen. El audio no se vuelve a transcribir.
    await webhook(eventoRecibido(otro, '¿Tienen una como esta?', { adjuntos: [{ type: 'image', url: archivo('torta.png'), mimeType: 'image/png' }] }))
    await esperar(async () => (await salientes(conversacion.id)).filter((m) => m.estado !== 'enviando').length === 2)
    const despues = await zernioFalso.estado()
    expect(despues.ia.pedidos.at(-1).imagenes).toBe(1)
    expect(despues.ia.pedidos.at(-1).pedido).toContain('¿Tienen una como esta? [foto del cliente: va adjunta]')
    expect(despues.transcripciones).toBe(transcripciones)
  })
})
