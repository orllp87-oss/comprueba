import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import { admin, anonimo, entrar, funcion, USUARIOS, type Sesion } from './ayuda'

/**
 * Permisos (PRD 2 y 12.4): se revisan con consultas directas a Supabase, sin pasar
 * por la pantalla. Un agente no lee conversaciones ajenas aunque lo intente.
 */
let dueno: Sesion
let agente1: Sesion
let agente2: Sesion
let otro: Sesion
/** Conversaciones del negocio de ejemplo, leídas con la llave de servicio (la verdad). */
let todas: { id: number; agente_id: string | null; contacto_id: number; estado: string }[]
let ajena: { id: number; contacto_id: number }
let propia: { id: number }
let sinAsignar: { id: number }

beforeAll(async () => {
  ;[dueno, agente1, agente2, otro] = await Promise.all([
    entrar(USUARIOS.dueno), entrar(USUARIOS.agente1), entrar(USUARIOS.agente2), entrar(USUARIOS.otro),
  ])
  const { data } = await admin.from('conversaciones').select('id, agente_id, contacto_id, estado').eq('negocio_id', dueno.negocioId).like('zernio_conversation_id', 'demo-conv-seed-%')
  todas = data ?? []
  ajena = todas.find((c) => c.agente_id === agente2.usuarioId && c.estado === 'abierta')!
  propia = todas.find((c) => c.agente_id === agente1.usuarioId && c.estado === 'abierta')!
  sinAsignar = todas.find((c) => c.agente_id === null)!
})

describe('conversaciones y mensajes', () => {
  it('la Dueña ve todas las conversaciones del negocio', async () => {
    const { data } = await dueno.db.from('conversaciones').select('id').like('zernio_conversation_id', 'demo-conv-seed-%')
    expect(data).toHaveLength(25)
  })

  it('el Agente ve solo las suyas y las que están sin asignar', async () => {
    const { data } = await agente1.db.from('conversaciones').select('id, agente_id').like('zernio_conversation_id', 'demo-conv-seed-%')
    const esperadas = todas.filter((c) => c.agente_id === agente1.usuarioId || c.agente_id === null)
    expect(data?.map((c) => c.id).sort()).toEqual(esperadas.map((c) => c.id).sort())
    expect(data?.every((c) => c.agente_id === agente1.usuarioId || c.agente_id === null)).toBe(true)
  })

  it('el Agente no puede leer una conversación ajena ni sus mensajes', async () => {
    const conversacion = await agente1.db.from('conversaciones').select('id').eq('id', ajena.id)
    expect(conversacion.data).toEqual([])
    const mensajes = await agente1.db.from('mensajes').select('id').eq('conversacion_id', ajena.id)
    expect(mensajes.data).toEqual([])
    // La Dueña sí
    const deLaDuena = await dueno.db.from('mensajes').select('id').eq('conversacion_id', ajena.id)
    expect(deLaDuena.data?.length).toBeGreaterThan(0)
  })

  it('nadie escribe directo en conversaciones o mensajes (solo con las funciones)', async () => {
    const cambiar = await dueno.db.from('conversaciones').update({ agente_id: dueno.usuarioId }).eq('id', ajena.id).select('id')
    expect(cambiar.error?.code).toBe('42501')
    const insertar = await dueno.db.from('mensajes').insert({ negocio_id: dueno.negocioId, conversacion_id: propia.id, direccion: 'saliente', texto: 'directo' })
    expect(insertar.error?.code).toBe('42501')
    const borrar = await dueno.db.from('mensajes').delete().eq('conversacion_id', propia.id)
    expect(borrar.error?.code).toBe('42501')
  })

  it('el Agente no puede responder, cerrar, tomar ni marcar como leída una conversación ajena', async () => {
    const enviar = await funcion(agente1, 'zernio-enviar', { accion: 'enviar', conversacion_id: ajena.id, texto: 'No debería', clave: randomUUID() })
    expect(enviar.estado).toBe(403)
    expect(enviar.cuerpo.error).toBe('No tienes acceso a esta conversación.')

    for (const accion of ['cerrar_conversacion', 'tomar_conversacion', 'marcar_leida', 'reabrir_conversacion']) {
      const r = await agente1.db.rpc(accion, { p_conversacion: ajena.id })
      expect(r.error?.code, accion).toBe('42501')
    }
    const ia = await funcion(agente1, 'ia-conversacion', { accion: 'sugerir', conversacion_id: ajena.id })
    expect(ia.estado).toBe(403)
    const adjunto = await funcion(agente1, 'zernio-adjunto', { mensaje_id: 1, indice: 0 })
    expect([400, 404]).toContain(adjunto.estado)
  })

  it('el Agente toma una sin asignar, pero no puede reasignar ni cerrar una que no es suya', async () => {
    const cerrarSinTomar = await agente1.db.rpc('cerrar_conversacion', { p_conversacion: sinAsignar.id })
    expect(cerrarSinTomar.error?.message).toMatch(/Tómala primero/)

    const reasignar = await agente1.db.rpc('asignar_conversacion', { p_conversacion: propia.id, p_agente: agente2.usuarioId })
    expect(reasignar.error?.code).toBe('42501')

    const tomar = await agente1.db.rpc('tomar_conversacion', { p_conversacion: sinAsignar.id })
    expect(tomar.error).toBeNull()
    const { data } = await admin.from('conversaciones').select('agente_id').eq('id', sinAsignar.id).single()
    expect(data?.agente_id).toBe(agente1.usuarioId)

    // Ya tomada, el otro agente deja de verla y no la puede tomar
    expect((await agente2.db.from('conversaciones').select('id').eq('id', sinAsignar.id)).data).toEqual([])
    expect((await agente2.db.rpc('tomar_conversacion', { p_conversacion: sinAsignar.id })).error?.code).toBe('42501')

    // La Dueña la deja otra vez sin asignar
    expect((await dueno.db.rpc('asignar_conversacion', { p_conversacion: sinAsignar.id, p_agente: null })).error).toBeNull()
  })

  it('la Dueña reasigna, y solo a personas activas del equipo', async () => {
    const aOtroNegocio = await dueno.db.rpc('asignar_conversacion', { p_conversacion: propia.id, p_agente: otro.usuarioId })
    expect(aOtroNegocio.error?.message).toMatch(/no está activa/)
    expect((await dueno.db.rpc('asignar_conversacion', { p_conversacion: propia.id, p_agente: agente2.usuarioId })).error).toBeNull()
    expect((await agente1.db.from('conversaciones').select('id').eq('id', propia.id)).data).toEqual([])
    await dueno.db.rpc('asignar_conversacion', { p_conversacion: propia.id, p_agente: agente1.usuarioId })
  })
})

describe('contactos', () => {
  it('el Agente ve solo los contactos de las conversaciones que puede ver', async () => {
    const visibles = new Set(todas.filter((c) => c.agente_id === agente1.usuarioId || c.agente_id === null).map((c) => c.contacto_id))
    const { data } = await agente1.db.from('contactos').select('id')
    expect(data?.map((c) => c.id).sort()).toEqual([...visibles].sort())

    const soloAjeno = todas.find((c) => !visibles.has(c.contacto_id))!
    expect((await agente1.db.from('contactos').select('id').eq('id', soloAjeno.contacto_id)).data).toEqual([])
    const editar = await agente1.db.from('contactos').update({ notas: 'intento' }).eq('id', soloAjeno.contacto_id).select('id')
    expect(editar.data).toEqual([])
  })

  it('el Agente edita los contactos de sus conversaciones; nadie los crea ni los borra a mano', async () => {
    const { data: fila } = await admin.from('conversaciones').select('contacto_id').eq('id', propia.id).single()
    const editar = await agente1.db.from('contactos').update({ notas: 'Nota de prueba' }).eq('id', fila!.contacto_id).select('notas')
    expect(editar.data).toEqual([{ notas: 'Nota de prueba' }])
    await admin.from('contactos').update({ notas: null }).eq('id', fila!.contacto_id)

    expect((await dueno.db.from('contactos').insert({ negocio_id: dueno.negocioId, nombre: 'A mano' })).error?.code).toBe('42501')
    expect((await dueno.db.from('contactos').delete().eq('id', fila!.contacto_id)).error?.code).toBe('42501')
  })
})

describe('oportunidades', () => {
  const base = () => ({ negocio_id: dueno.negocioId, titulo: 'Prueba de permisos', monto_estimado: 100, proxima_accion: 'Llamar mañana' })
  let contactoPropio: number

  beforeAll(async () => {
    const { data } = await admin.from('conversaciones').select('contacto_id').eq('id', propia.id).single()
    contactoPropio = data!.contacto_id
  })

  it('el Agente ve solo las suyas; la Dueña, todas', async () => {
    const { data: suyas } = await agente1.db.from('oportunidades').select('agente_id')
    expect(suyas?.length).toBeGreaterThan(0)
    expect(suyas?.every((o) => o.agente_id === agente1.usuarioId)).toBe(true)
    const { data: deTodos } = await dueno.db.from('oportunidades').select('id')
    expect(deTodos).toHaveLength(10)
  })

  it('el Agente no puede crear una oportunidad a nombre de otra persona', async () => {
    const r = await agente1.db.from('oportunidades').insert({ ...base(), contacto_id: contactoPropio, agente_id: agente2.usuarioId })
    expect(r.error?.code).toBe('42501')
  })

  it('exige próxima acción, monto final al ganar y motivo al perder', async () => {
    const sinAccion = await agente1.db.from('oportunidades').insert({ ...base(), contacto_id: contactoPropio, agente_id: agente1.usuarioId, proxima_accion: '   ' })
    expect(sinAccion.error?.message).toContain('oportunidades_proxima_accion')

    const { data: creada, error } = await agente1.db
      .from('oportunidades').insert({ ...base(), contacto_id: contactoPropio, conversacion_id: propia.id, agente_id: agente1.usuarioId }).select().single()
    expect(error).toBeNull()

    const ganarSinMonto = await agente1.db.from('oportunidades').update({ etapa: 'ganada' }).eq('id', creada.id)
    expect(ganarSinMonto.error?.message).toContain('oportunidades_ganada_con_monto')
    const perderSinMotivo = await agente1.db.from('oportunidades').update({ etapa: 'perdida', motivo_perdida: '  ' }).eq('id', creada.id)
    expect(perderSinMotivo.error?.message).toContain('oportunidades_perdida_con_motivo')

    const ganar = await agente1.db.from('oportunidades').update({ etapa: 'ganada', monto_final: 90 }).eq('id', creada.id).select().single()
    expect(ganar.data).toMatchObject({ etapa: 'ganada', monto_final: 90 })
    expect(ganar.data.cerrada_en).not.toBeNull()

    // El otro agente no la ve ni la puede cambiar
    expect((await agente2.db.from('oportunidades').update({ titulo: 'Robada' }).eq('id', creada.id).select()).data).toEqual([])
    await admin.from('oportunidades').delete().eq('id', creada.id)
  })
})

describe('respuestas rápidas, canales, reportes y equipo', () => {
  it('el Agente usa las respuestas rápidas pero no las crea, edita ni borra', async () => {
    const { data } = await agente1.db.from('respuestas_rapidas').select('id')
    expect(data).toHaveLength(6)
    expect((await agente1.db.from('respuestas_rapidas').insert({ negocio_id: dueno.negocioId, titulo: 'x', texto: 'y' })).error?.code).toBe('42501')
    expect((await agente1.db.from('respuestas_rapidas').update({ texto: 'cambiado' }).eq('id', data![0].id).select()).data).toEqual([])
    expect((await agente1.db.from('respuestas_rapidas').delete().eq('id', data![0].id).select()).data).toEqual([])
    expect((await admin.from('respuestas_rapidas').select('id').eq('negocio_id', dueno.negocioId)).data).toHaveLength(6)
  })

  it('el Agente no ve los canales ni el estado de Zernio; la Dueña sí', async () => {
    expect((await agente1.db.from('canales').select('id')).data).toEqual([])
    expect((await agente1.db.rpc('estado_integracion', { p_negocio: dueno.negocioId })).error?.code).toBe('42501')
    expect((await agente1.db.rpc('simular_mensaje_demo', { p_negocio: dueno.negocioId })).error?.code).toBe('42501')
    expect((await dueno.db.from('canales').select('id')).data?.length).toBeGreaterThanOrEqual(3)
  })

  it('el Agente no gestiona el equipo ni ve la guía de inicio', async () => {
    expect((await agente1.db.rpc('listar_equipo', { p_negocio: dueno.negocioId })).error?.code).toBe('42501')
    expect((await agente1.db.rpc('datos_guia', { p_negocio: dueno.negocioId })).error?.code).toBe('42501')
    const invitar = await funcion(agente1, 'invitar-miembro', { negocio_id: dueno.negocioId, email: 'x@ejemplo.test', rol: 'agente' })
    expect(invitar.estado).toBe(403)
  })

  it('no se puede desactivar a un agente con conversaciones abiertas: pide reasignarlas', async () => {
    const { data: equipo } = await dueno.db.rpc('listar_equipo', { p_negocio: dueno.negocioId })
    const miembro = (equipo as { miembro_id: number; usuario_id: string }[]).find((m) => m.usuario_id === agente2.usuarioId)!
    const r = await dueno.db.rpc('cambiar_estado_miembro', { p_miembro: miembro.miembro_id, p_activo: false })
    expect(r.error?.message).toMatch(/Reasígnalas en la bandeja antes de desactivarla/)
    const { data } = await admin.from('miembros').select('activo').eq('id', miembro.miembro_id).single()
    expect(data?.activo).toBe(true)
  })
})

describe('otros negocios y visitantes', () => {
  it('otro negocio no ve nada del negocio de ejemplo', async () => {
    for (const tabla of ['conversaciones', 'mensajes', 'contactos', 'oportunidades', 'respuestas_rapidas', 'canales']) {
      const { data } = await otro.db.from(tabla).select('negocio_id')
      expect(data?.every((f) => f.negocio_id === otro.negocioId), tabla).toBe(true)
    }
    expect((await otro.db.from('conversaciones').select('id')).data).toHaveLength(1)
    expect((await otro.db.rpc('reporte_conversaciones', { p_negocio: dueno.negocioId, p_mes: '2026-12-01', p_zona: 'UTC' })).error?.code).toBe('42501')
    expect((await otro.db.rpc('agentes_del_negocio', { p_negocio: dueno.negocioId })).error?.code).toBe('42501')
  })

  it('un visitante sin sesión no lee nada', async () => {
    const visitante = anonimo()
    for (const tabla of ['conversaciones', 'mensajes', 'contactos', 'oportunidades', 'respuestas_rapidas', 'canales', 'eventos_zernio', 'integracion_zernio']) {
      const { data, error } = await visitante.from(tabla).select('*').limit(1)
      expect(data ?? [], tabla).toEqual([])
      expect(error, tabla).not.toBeNull()
    }
  })

  it('las funciones internas de Zernio y sus tablas no se pueden usar desde el navegador', async () => {
    for (const sesion of [dueno, agente1]) {
      expect((await sesion.db.rpc('zernio_mensaje_entrante', { p: {} })).error).not.toBeNull()
      expect((await sesion.db.rpc('zernio_confirmar_envio', { p_mensaje: 1, p_zernio_id: 'x' })).error).not.toBeNull()
      expect((await sesion.db.rpc('zernio_registrar_evento', { p_id: 'x', p_tipo: 'y', p_negocio: null, p_datos: {} })).error).not.toBeNull()
      expect((await sesion.db.from('eventos_zernio').select('*')).error?.code).toBe('42501')
      expect((await sesion.db.from('integracion_zernio').select('*')).error?.code).toBe('42501')
    }
  })
})
