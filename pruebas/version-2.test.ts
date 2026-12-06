import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  admin, conversacionDe, entrar, escenarioNuevo, esperar, eventoRecibido, funcion, limpiar, mensajesDe, unico, USUARIOS, webhook,
  zernioFalso, type Escenario, type Sesion,
} from './ayuda'

/**
 * Versión 2: etiquetas, plantillas de WhatsApp, adjuntos salientes, reparto
 * automático, horario y traspaso de la IA, recordatorios, campañas y unir contactos.
 */
let dueno: Sesion
let agente1: Sesion
let agente2: Sesion
const cuenta = unico('cuenta-v2')
let canalId: number

const pausa = (ms: number) => new Promise((listo) => setTimeout(listo, ms))
const HACE_DOS_DIAS = () => new Date(Date.now() - 48 * 3600_000).toISOString()

/** Crea una conversación nueva con un mensaje del cliente y la devuelve. */
async function conversacionNueva(texto = 'Hola'): Promise<{ e: Escenario; id: number; contacto_id: number; agente_id: string | null }> {
  const e = escenarioNuevo(dueno.negocioId, cuenta)
  expect((await webhook(eventoRecibido(e, texto))).estado).toBe(200)
  const c = await esperar(() => conversacionDe(e))
  return { e, id: c.id, contacto_id: c.contacto_id, agente_id: c.agente_id }
}

const pedidosDeZernio = async (ruta: RegExp, metodo = 'POST') =>
  (await zernioFalso.estado()).registro.filter((r: { metodo: string; ruta: string }) => r.metodo === metodo && ruta.test(r.ruta))

beforeAll(async () => {
  dueno = await entrar(USUARIOS.dueno)
  agente1 = await entrar(USUARIOS.agente1)
  agente2 = await entrar(USUARIOS.agente2)
  await zernioFalso.reiniciar()
  // La primera conversación crea el canal de prueba
  await conversacionNueva('Primer mensaje')
  const { data } = await admin.from('canales').select('id').eq('zernio_account_id', cuenta).single()
  canalId = data!.id
})

afterAll(async () => {
  await admin.from('ajustes_atencion').delete().eq('negocio_id', dueno.negocioId)
  await admin.from('ajustes_ia').update({ activa: false, instrucciones: '', solo_fuera_de_horario: false, traspaso: true, ultimo_error: null, ultimo_error_en: null }).eq('negocio_id', dueno.negocioId)
  await admin.from('etiquetas').delete().eq('negocio_id', dueno.negocioId).like('nombre', 'v2-%')
  await admin.from('oportunidades').delete().eq('negocio_id', dueno.negocioId).like('titulo', 'v2-%')
  await admin.from('notificaciones').delete().eq('negocio_id', dueno.negocioId).like('titulo', 'Seguimiento%v2-%')
  // La campaña creó el perfil del negocio en el Zernio falso: se deja como estaba
  await admin.from('integracion_zernio').update({ zernio_profile_id: null }).eq('negocio_id', dueno.negocioId)
  await limpiar(cuenta)
  await zernioFalso.reiniciar()
})

describe('etiquetas', () => {
  it('el Dueño las crea, el Agente no; el Agente etiqueta solo las conversaciones que ve', async () => {
    const nombre = unico('v2-etiqueta')
    const creada = await dueno.db.from('etiquetas').insert({ negocio_id: dueno.negocioId, nombre }).select('id').single()
    expect(creada.error).toBeNull()
    const delAgente = await agente1.db.from('etiquetas').insert({ negocio_id: dueno.negocioId, nombre: unico('v2-no') })
    expect(delAgente.error).not.toBeNull()

    const c = await conversacionNueva()
    // Sin asignar: el Agente la ve y la puede etiquetar
    expect((await agente1.db.rpc('etiquetar_conversacion', { p_conversacion: c.id, p_etiqueta: creada.data!.id, p_poner: true })).error).toBeNull()
    const vista = await agente1.db.from('conversacion_etiquetas').select('etiqueta_id').eq('conversacion_id', c.id)
    expect(vista.data).toEqual([{ etiqueta_id: creada.data!.id }])

    // Asignada a otra persona: ya no la ve ni la puede etiquetar
    await admin.from('conversaciones').update({ agente_id: agente2.usuarioId }).eq('id', c.id)
    expect((await agente1.db.rpc('etiquetar_conversacion', { p_conversacion: c.id, p_etiqueta: creada.data!.id, p_poner: false })).error).not.toBeNull()
    expect((await agente1.db.from('conversacion_etiquetas').select('etiqueta_id').eq('conversacion_id', c.id)).data).toEqual([])
  })
})

describe('plantillas de WhatsApp', () => {
  it('se traen de Zernio y se marcan las que no se pueden enviar desde la app', async () => {
    await zernioFalso.plantillas([
      { id: '1', name: 'retomar', language: 'es', status: 'APPROVED', category: 'UTILITY', components: [{ type: 'BODY', text: 'Hola {{1}}, tu pedido {{2}} sigue pendiente.' }] },
      { id: '2', name: 'con_imagen', language: 'es', status: 'APPROVED', category: 'MARKETING', components: [{ type: 'HEADER', format: 'IMAGE' }, { type: 'BODY', text: 'Mira esto' }] },
      { id: '3', name: 'en_revision', language: 'es', status: 'PENDING', category: 'UTILITY', components: [{ type: 'BODY', text: 'Gracias por tu compra.' }] },
    ])
    const r = await funcion(dueno, 'zernio-campanas', { accion: 'plantillas', negocio_id: dueno.negocioId })
    expect(r.estado).toBe(200)
    const { data } = await dueno.db.from('plantillas_whatsapp').select('nombre, estado, variables, compatible').eq('canal_id', canalId).order('nombre')
    expect(data).toEqual([
      { nombre: 'con_imagen', estado: 'APPROVED', variables: 0, compatible: false },
      { nombre: 'en_revision', estado: 'PENDING', variables: 0, compatible: true },
      { nombre: 'retomar', estado: 'APPROVED', variables: 2, compatible: true },
    ])
    // El Agente no puede traerlas (no tiene canales.ver)
    expect((await funcion(agente1, 'zernio-campanas', { accion: 'plantillas', negocio_id: dueno.negocioId })).estado).toBe(403)
  })

  it('con la ventana de 24 horas cerrada no sale texto, pero sí una plantilla aprobada', async () => {
    const c = await conversacionNueva()
    await admin.from('conversaciones').update({ ultimo_entrante_en: HACE_DOS_DIAS() }).eq('id', c.id)

    const texto = await funcion(dueno, 'zernio-enviar', { accion: 'enviar', conversacion_id: c.id, texto: 'Hola de nuevo', clave: crypto.randomUUID() })
    expect(texto.estado).toBe(400)
    expect(texto.cuerpo.codigo).toBe('ventana_cerrada')

    const { data: plantillas } = await admin.from('plantillas_whatsapp').select('id, nombre').eq('canal_id', canalId)
    const id = (nombre: string) => plantillas!.find((p) => p.nombre === nombre)!.id

    // Faltan datos, está en revisión o no es compatible: no sale
    for (const cuerpo of [
      { plantilla_id: id('retomar'), variables: ['Ana'] },
      { plantilla_id: id('en_revision'), variables: [] },
      { plantilla_id: id('con_imagen'), variables: [] },
    ]) {
      const r = await funcion(dueno, 'zernio-enviar', { accion: 'enviar', conversacion_id: c.id, texto: '', clave: crypto.randomUUID(), ...cuerpo })
      expect(r.estado).toBe(400)
    }

    const enviada = await funcion(dueno, 'zernio-enviar', {
      accion: 'enviar', conversacion_id: c.id, texto: '', clave: crypto.randomUUID(), plantilla_id: id('retomar'), variables: ['Ana', 'A-15'],
    })
    expect(enviada.estado).toBe(200)
    expect(enviada.cuerpo.mensaje.estado).toBe('enviado')
    expect(enviada.cuerpo.mensaje.texto).toBe('Hola Ana, tu pedido A-15 sigue pendiente.')

    const pedidos = await pedidosDeZernio(new RegExp(`/inbox/conversations/${c.e.conversacion}/messages$`))
    expect(pedidos).toHaveLength(1)
    expect(pedidos[0].cuerpo.template).toEqual({
      elements: [{ name: 'retomar', language: 'es', components: [{ type: 'body', parameters: [{ type: 'text', text: 'Ana' }, { type: 'text', text: 'A-15' }] }] }],
    })
    expect(pedidos[0].cuerpo.message).toBeUndefined()
  })
})

describe('adjuntos salientes', () => {
  it('el archivo se sube al depósito y Zernio recibe un enlace firmado con su tipo', async () => {
    const c = await conversacionNueva()
    const ruta = `${dueno.negocioId}/${c.id}/${crypto.randomUUID()}.pdf`
    const subida = await dueno.db.storage.from('adjuntos').upload(ruta, new Blob(['%PDF-1.4 prueba'], { type: 'application/pdf' }), { contentType: 'application/pdf' })
    expect(subida.error).toBeNull()

    const r = await funcion(dueno, 'zernio-enviar', {
      accion: 'enviar', conversacion_id: c.id, texto: 'Te envío el catálogo', clave: crypto.randomUUID(),
      adjunto: { tipo: 'file', ruta, mime: 'application/pdf', nombre: 'catalogo.pdf' },
    })
    expect(r.estado).toBe(200)
    expect(r.cuerpo.mensaje.adjuntos).toEqual([{ tipo: 'file', ruta, mime: 'application/pdf', nombre: 'catalogo.pdf' }])

    const [pedido] = await pedidosDeZernio(new RegExp(`/inbox/conversations/${c.e.conversacion}/messages$`))
    expect(pedido.cuerpo.message).toBe('Te envío el catálogo')
    expect(pedido.cuerpo.attachmentType).toBe('file')
    expect(pedido.cuerpo.attachmentName).toBe('catalogo.pdf')
    expect(String(pedido.cuerpo.attachmentUrl)).toContain('/storage/v1/object/sign/adjuntos/')

    await admin.storage.from('adjuntos').remove([ruta])
  })

  it('no acepta un archivo de otra conversación ni uno que no existe', async () => {
    const c = await conversacionNueva()
    for (const ruta of [`${dueno.negocioId}/${c.id}/no-existe.png`, `${dueno.negocioId}/999999/otro.png`]) {
      const r = await funcion(dueno, 'zernio-enviar', {
        accion: 'enviar', conversacion_id: c.id, texto: '', clave: crypto.randomUUID(), adjunto: { tipo: 'image', ruta, mime: 'image/png', nombre: 'a.png' },
      })
      expect(r.estado).toBe(400)
    }
    // El Agente no puede subir a una conversación que no ve
    await admin.from('conversaciones').update({ agente_id: agente2.usuarioId }).eq('id', c.id)
    const ajena = await agente1.db.storage.from('adjuntos').upload(`${dueno.negocioId}/${c.id}/x.png`, new Blob(['x'], { type: 'image/png' }))
    expect(ajena.error).not.toBeNull()
  })
})

describe('reparto automático', () => {
  it('las conversaciones nuevas se asignan por turnos entre los agentes', async () => {
    const guardado = await dueno.db.from('ajustes_atencion').upsert({ negocio_id: dueno.negocioId, asignacion_automatica: true })
    expect(guardado.error).toBeNull()
    // El Agente no puede cambiar los ajustes
    const delAgente = await agente1.db.from('ajustes_atencion').update({ asignacion_automatica: false }).eq('negocio_id', dueno.negocioId).select()
    expect(delAgente.data ?? []).toHaveLength(0)

    const a = await conversacionNueva()
    const b = await conversacionNueva()
    const c = await conversacionNueva()
    const agentes = [agente1.usuarioId, agente2.usuarioId]
    expect(agentes).toContain(a.agente_id)
    expect(agentes).toContain(b.agente_id)
    expect(b.agente_id).not.toBe(a.agente_id)
    expect(c.agente_id).toBe(a.agente_id)

    await dueno.db.from('ajustes_atencion').update({ asignacion_automatica: false }).eq('negocio_id', dueno.negocioId)
    expect((await conversacionNueva()).agente_id).toBeNull()
  })
})

describe('la IA: horario de atención y traspaso', () => {
  const todosLosDias = { usar_horario: true, zona: 'UTC', dias: [1, 2, 3, 4, 5, 6, 7], abre: '00:00', cierra: '23:59:59' }

  it('en "solo fuera de horario" no responde mientras el negocio atiende', async () => {
    await dueno.db.from('ajustes_ia').upsert({ negocio_id: dueno.negocioId, activa: true, instrucciones: 'Vendemos tortas.', solo_fuera_de_horario: true, traspaso: true })
    await dueno.db.from('ajustes_atencion').upsert({ negocio_id: dueno.negocioId, ...todosLosDias })
    expect((await dueno.db.rpc('en_horario', { p_negocio: dueno.negocioId })).data).toBe(true)

    const c = await conversacionNueva('¿Tienen tortas?')
    await pausa(1500)
    expect((await mensajesDe(c.id)).filter((m) => m.direccion === 'saliente')).toHaveLength(0)

    // Sin días de atención el negocio está cerrado: ahora sí responde
    await dueno.db.from('ajustes_atencion').update({ dias: [] }).eq('negocio_id', dueno.negocioId)
    expect((await dueno.db.rpc('en_horario', { p_negocio: dueno.negocioId })).data).toBe(false)
    const d = await conversacionNueva('¿Y de chocolate?')
    await esperar(async () => (await mensajesDe(d.id)).find((m) => m.direccion === 'saliente' && m.estado !== 'enviando'))
  })

  it('cuando la IA pide una persona, envía su mensaje sin la marca, se detiene y avisa al equipo', async () => {
    await zernioFalso.iaRespuesta('[PERSONA] Con gusto, en un momento te atiende una persona del equipo.')
    const c = await conversacionNueva('Quiero hablar con una persona')
    const respuesta = await esperar(async () => (await mensajesDe(c.id)).find((m) => m.direccion === 'saliente' && m.estado !== 'enviando'))
    expect(respuesta.texto).toBe('Con gusto, en un momento te atiende una persona del equipo.')
    expect(respuesta.es_ia).toBe(true)

    const conversacion = await esperar(async () => {
      const { data } = await admin.from('conversaciones').select('ia_pausada, pide_persona').eq('id', c.id).single()
      return data?.pide_persona ? data : null
    })
    expect(conversacion.ia_pausada).toBe(true)
    const { data: avisos } = await admin.from('notificaciones').select('titulo').eq('enlace', `/conversaciones/${c.id}`).eq('titulo', 'Un cliente necesita a una persona')
    expect(avisos!.length).toBeGreaterThan(0)

    // Cuando una persona responde, la conversación ya no espera a nadie
    const r = await funcion(dueno, 'zernio-enviar', { accion: 'enviar', conversacion_id: c.id, texto: 'Hola, soy del equipo', clave: crypto.randomUUID() })
    expect(r.estado).toBe(200)
    expect((await admin.from('conversaciones').select('pide_persona').eq('id', c.id).single()).data!.pide_persona).toBe(false)

    await zernioFalso.iaRespuesta(null)
    await admin.from('ajustes_ia').update({ activa: false }).eq('negocio_id', dueno.negocioId)
  })
})

describe('recordatorios de seguimiento', () => {
  it('avisa una vez al día de la oportunidad vencida y del cliente sin respuesta', async () => {
    const c = await conversacionNueva('¿Me ayudan?')
    const titulo = unico('v2-oportunidad')
    const creada = await admin.from('oportunidades').insert({
      negocio_id: dueno.negocioId, contacto_id: c.contacto_id, titulo, agente_id: agente1.usuarioId,
      proxima_accion: 'Llamar para confirmar', fecha_proxima_accion: '2020-01-01',
    })
    expect(creada.error).toBeNull()
    // El cliente escribió hace 3 horas y nadie contestó; el negocio avisa a las 2 horas
    const hace3h = new Date(Date.now() - 3 * 3600_000).toISOString()
    await admin.from('conversaciones').update({ ultimo_entrante_en: hace3h, ultimo_mensaje_en: hace3h, agente_id: agente2.usuarioId }).eq('id', c.id)
    await admin.from('ajustes_atencion').upsert({ negocio_id: dueno.negocioId, horas_sin_respuesta: 2, recordar_oportunidades: true })

    expect((await admin.rpc('zernio_recordatorios')).error).toBeNull()
    const deLaOportunidad = () => admin.from('notificaciones').select('usuario_id, mensaje').eq('titulo', `Seguimiento vencido: ${titulo}`)
    const delChat = () => admin.from('notificaciones').select('usuario_id').eq('enlace', `/conversaciones/${c.id}`).like('titulo', '%espera tu respuesta')
    expect((await deLaOportunidad()).data).toEqual([{ usuario_id: agente1.usuarioId, mensaje: 'Llamar para confirmar' }])
    expect((await delChat()).data).toEqual([{ usuario_id: agente2.usuarioId }])

    // Aunque los lean, no se repiten en la siguiente pasada
    await admin.from('notificaciones').update({ leida: true }).eq('negocio_id', dueno.negocioId)
    await admin.rpc('zernio_recordatorios')
    expect((await deLaOportunidad()).data).toHaveLength(1)
    expect((await delChat()).data).toHaveLength(1)

    // Nadie más que el servidor puede lanzarlos
    expect((await dueno.db.rpc('zernio_recordatorios')).error).not.toBeNull()
  })
})

describe('campañas', () => {
  it('se crea con sus destinatarios, se envía una sola vez por Zernio y se actualizan los totales', async () => {
    const { data: plantilla } = await admin.from('plantillas_whatsapp').select('id').eq('canal_id', canalId).eq('nombre', 'retomar').single()
    const argumentos = { p_negocio: dueno.negocioId, p_nombre: 'Promo de prueba', p_plantilla: plantilla!.id, p_variables: ['cliente', 'P-1'], p_etiqueta: null }

    // El Agente no puede crear campañas ni verlas
    expect((await agente1.db.rpc('crear_campana', argumentos)).error).not.toBeNull()

    const creada = await dueno.db.rpc('crear_campana', argumentos)
    expect(creada.error).toBeNull()
    const { id, total } = creada.data as { id: number; total: number }
    expect(total).toBeGreaterThan(3)
    expect((await agente1.db.from('campanas').select('id').eq('id', id)).data).toEqual([])
    expect((await funcion(agente1, 'zernio-campanas', { accion: 'enviar', campana_id: id })).estado).toBe(403)

    const enviada = await funcion(dueno, 'zernio-campanas', { accion: 'enviar', campana_id: id })
    expect(enviada.estado).toBe(200)
    expect(enviada.cuerpo.campana.estado).toBe('enviando')
    expect(enviada.cuerpo.campana.enviados).toBe(total)

    const { campanas } = await zernioFalso.estado()
    expect(campanas).toHaveLength(1)
    expect(campanas[0].phones).toHaveLength(total)
    expect(campanas[0].phones.every((t: string) => /^\+\d+$/.test(t))).toBe(true)
    expect(campanas[0].cuerpo.platform).toBe('whatsapp')
    expect(campanas[0].cuerpo.profileId).toBe(`perfil-${dueno.negocioId}`)
    expect(campanas[0].cuerpo.template.variableMapping).toEqual({ 1: { field: 'custom', customValue: 'cliente' }, 2: { field: 'custom', customValue: 'P-1' } })

    // Un segundo intento no vuelve a enviar
    const otra = await funcion(dueno, 'zernio-campanas', { accion: 'enviar', campana_id: id })
    expect(otra.estado).toBe(400)
    expect((await pedidosDeZernio(/^\/broadcasts\/[^/]+\/send$/)).length).toBe(1)

    const actualizada = await funcion(dueno, 'zernio-campanas', { accion: 'actualizar', campana_id: id })
    expect(actualizada.estado).toBe(200)
    expect(actualizada.cuerpo.campana.estado).toBe('enviada')
    expect(actualizada.cuerpo.campana.entregados).toBe(total)
  })

  it('con una etiqueta llega solo a quienes la tienen', async () => {
    const etiqueta = await dueno.db.from('etiquetas').insert({ negocio_id: dueno.negocioId, nombre: unico('v2-vip') }).select('id').single()
    const c = await conversacionNueva()
    await dueno.db.rpc('etiquetar_conversacion', { p_conversacion: c.id, p_etiqueta: etiqueta.data!.id, p_poner: true })
    const { data: plantilla } = await admin.from('plantillas_whatsapp').select('id').eq('canal_id', canalId).eq('nombre', 'retomar').single()

    const creada = await dueno.db.rpc('crear_campana', { p_negocio: dueno.negocioId, p_nombre: 'Solo VIP', p_plantilla: plantilla!.id, p_variables: ['a', 'b'], p_etiqueta: etiqueta.data!.id })
    expect(creada.error).toBeNull()
    const { data: destinatarios } = await dueno.db.from('campana_destinatarios').select('contacto_id, telefono').eq('campana_id', (creada.data as { id: number }).id)
    expect(destinatarios).toEqual([{ contacto_id: c.contacto_id, telefono: `+${c.e.telefono}` }])

    // Sin enviar se puede borrar
    expect((await dueno.db.from('campanas').delete().eq('id', (creada.data as { id: number }).id).select('id')).data).toHaveLength(1)
  })
})

describe('unir contactos', () => {
  it('todo lo del duplicado pasa al principal y el duplicado se borra', async () => {
    const a = await conversacionNueva('Soy Ana por WhatsApp')
    const b = await conversacionNueva('Soy Ana desde otro número')
    await admin.from('contactos').update({ email: 'ana@ejemplo.test', notas: 'Prefiere tardes' }).eq('id', b.contacto_id)

    // El Agente no puede unir
    expect((await agente1.db.rpc('unir_contactos', { p_principal: a.contacto_id, p_duplicado: b.contacto_id })).error).not.toBeNull()

    expect((await dueno.db.rpc('unir_contactos', { p_principal: a.contacto_id, p_duplicado: b.contacto_id })).error).toBeNull()
    const { data: conversaciones } = await admin.from('conversaciones').select('id').eq('contacto_id', a.contacto_id).order('id')
    expect(conversaciones!.map((c) => c.id)).toEqual([a.id, b.id])
    const { data: identidades } = await admin.from('contacto_identidades').select('id_en_plataforma').eq('contacto_id', a.contacto_id)
    expect(identidades!.map((i) => i.id_en_plataforma).sort()).toEqual([a.e.telefono, b.e.telefono].sort())
    const { data: principal } = await admin.from('contactos').select('email, notas').eq('id', a.contacto_id).single()
    expect(principal).toEqual({ email: 'ana@ejemplo.test', notas: 'Prefiere tardes' })
    expect((await admin.from('contactos').select('id').eq('id', b.contacto_id)).data).toEqual([])
  })
})
