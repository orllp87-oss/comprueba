import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import { admin, entrar, esperar, funcion, USUARIOS, type Sesion } from './ayuda'

/**
 * Reportes, guía de inicio y modo demo (PRD 8, 10, 11 y 13).
 * Los reportes se comparan con cuentas hechas aquí a partir de las filas reales.
 */
const ZONA = 'America/Guayaquil'
let dueno: Sesion
let agente1: Sesion

/** Meses a revisar: el actual y el anterior (los datos de ejemplo abarcan los últimos 7 días). */
const meses = () => {
  const hoy = new Date()
  const primero = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`
  return [primero(hoy), primero(new Date(hoy.getFullYear(), hoy.getMonth() - 1, 1))]
}
/** Mes (AAAA-MM) y día (AAAA-MM-DD) de una fecha en la zona horaria del reporte. */
const diaLocal = (fecha: string) => new Intl.DateTimeFormat('en-CA', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(fecha))
const enMes = (fecha: string | null, mes: string) => Boolean(fecha) && diaLocal(fecha!).slice(0, 7) === mes.slice(0, 7)

beforeAll(async () => {
  ;[dueno, agente1] = await Promise.all([entrar(USUARIOS.dueno), entrar(USUARIOS.agente1)])
})

describe('reporte de conversaciones', () => {
  it('coincide con los datos: nuevas y cerradas por canal y por día', async () => {
    const { data: filas } = await admin.from('conversaciones').select('plataforma, creado_en, cerrada_en, agente_id').eq('negocio_id', dueno.negocioId)
    for (const mes of meses()) {
      for (const [sesion, propias] of [[dueno, filas!], [agente1, filas!.filter((f) => f.agente_id === agente1.usuarioId)]] as const) {
        const { data, error } = await sesion.db.rpc('reporte_conversaciones', { p_negocio: dueno.negocioId, p_mes: mes, p_zona: ZONA })
        expect(error).toBeNull()

        const esperado = new Map<string, { nuevas: number; cerradas: number }>()
        const sumar = (fecha: string, plataforma: string, campo: 'nuevas' | 'cerradas') => {
          const clave = `${diaLocal(fecha)}|${plataforma}`
          const actual = esperado.get(clave) ?? { nuevas: 0, cerradas: 0 }
          actual[campo]++
          esperado.set(clave, actual)
        }
        for (const f of propias) {
          if (enMes(f.creado_en, mes)) sumar(f.creado_en, f.plataforma, 'nuevas')
          if (enMes(f.cerrada_en, mes)) sumar(f.cerrada_en, f.plataforma, 'cerradas')
        }
        const recibido = new Map((data as { dia: string; plataforma: string; nuevas: number; cerradas: number }[]).map((d) => [`${d.dia}|${d.plataforma}`, { nuevas: d.nuevas, cerradas: d.cerradas }]))
        expect(recibido).toEqual(esperado)
      }
    }
    // Entre los dos meses están las 25 conversaciones de ejemplo
    const totales = await Promise.all(meses().map((mes) => dueno.db.rpc('reporte_conversaciones', { p_negocio: dueno.negocioId, p_mes: mes, p_zona: ZONA })))
    const nuevas = totales.flatMap((t) => t.data as { nuevas: number }[]).reduce((s, d) => s + d.nuevas, 0)
    expect(nuevas).toBeGreaterThanOrEqual(25)
  })
})

describe('reporte por agente', () => {
  it('coincide con los datos: atendidas, mensajes enviados y primera respuesta', async () => {
    const { data: mensajes } = await admin.from('mensajes').select('conversacion_id, direccion, autor_id, estado, creado_en').eq('negocio_id', dueno.negocioId).order('creado_en')
    for (const mes of meses()) {
      const { data, error } = await dueno.db.rpc('reporte_agentes', { p_negocio: dueno.negocioId, p_mes: mes, p_zona: ZONA })
      expect(error).toBeNull()
      const filas = data as { agente_id: string; nombre: string; atendidas: number; enviados: number; primera_respuesta_seg: number | null }[]

      for (const fila of filas) {
        const suyos = mensajes!.filter((m) => m.direccion === 'saliente' && m.autor_id === fila.agente_id && m.estado !== 'fallo' && enMes(m.creado_en, mes))
        expect(fila.enviados, `${fila.nombre} enviados`).toBe(suyos.length)
        expect(fila.atendidas, `${fila.nombre} atendidas`).toBe(new Set(suyos.map((m) => m.conversacion_id)).size)

        // Primera respuesta: por conversación, del primer mensaje del cliente a la primera respuesta del CRM
        const demoras: number[] = []
        for (const conversacion of new Set(mensajes!.map((m) => m.conversacion_id))) {
          const propios = mensajes!.filter((m) => m.conversacion_id === conversacion)
          const primerEntrante = propios.find((m) => m.direccion === 'entrante')
          if (!primerEntrante) continue
          const respuesta = propios.find((m) => m.direccion === 'saliente' && m.autor_id && m.estado !== 'fallo' && m.creado_en > primerEntrante.creado_en)
          if (respuesta?.autor_id === fila.agente_id && enMes(respuesta.creado_en, mes)) {
            demoras.push((new Date(respuesta.creado_en).getTime() - new Date(primerEntrante.creado_en).getTime()) / 1000)
          }
        }
        const promedio = demoras.length ? Math.round(demoras.reduce((a, b) => a + b, 0) / demoras.length) : null
        expect(fila.primera_respuesta_seg === null ? null : Number(fila.primera_respuesta_seg), `${fila.nombre} primera respuesta`).toBe(promedio)
      }
      expect(filas.map((f) => f.nombre)).toEqual(expect.arrayContaining(['Daniela Dueña', 'Andrés Agente', 'Sofía Agente']))
    }
  })

  it('el Agente solo ve su propia fila', async () => {
    const { data } = await agente1.db.rpc('reporte_agentes', { p_negocio: dueno.negocioId, p_mes: meses()[0], p_zona: ZONA })
    expect((data as { agente_id: string }[]).map((f) => f.agente_id)).toEqual([agente1.usuarioId])
  })
})

describe('reporte de oportunidades', () => {
  it('coincide con los datos: cantidad y monto por etapa, y ganadas y perdidas del mes con motivo', async () => {
    const { data: filas } = await admin.from('oportunidades').select('*').eq('negocio_id', dueno.negocioId)
    for (const mes of meses()) {
      for (const [sesion, propias] of [[dueno, filas!], [agente1, filas!.filter((f) => f.agente_id === agente1.usuarioId)]] as const) {
        const { data, error } = await sesion.db.rpc('reporte_oportunidades', { p_negocio: dueno.negocioId, p_mes: mes, p_zona: ZONA })
        expect(error).toBeNull()
        const reporte = data as { etapas: { etapa: string; cantidad: number; monto: number }[]; cerradas: { id: number; etapa: string; motivo: string | null; monto: number }[] }

        expect(reporte.etapas.map((e) => e.etapa)).toEqual(['nueva', 'contactado', 'propuesta', 'ganada', 'perdida'])
        for (const etapa of reporte.etapas) {
          const suyas = propias.filter((o) => o.etapa === etapa.etapa && enMes(o.creado_en, mes))
          expect(etapa.cantidad, etapa.etapa).toBe(suyas.length)
          expect(Number(etapa.monto), etapa.etapa).toBeCloseTo(suyas.reduce((s, o) => s + Number(o.etapa === 'ganada' ? o.monto_final : o.monto_estimado), 0), 2)
        }
        const cerradas = propias.filter((o) => ['ganada', 'perdida'].includes(o.etapa) && enMes(o.cerrada_en, mes))
        expect(reporte.cerradas.map((c) => c.id).sort()).toEqual(cerradas.map((c) => c.id).sort())
        for (const c of reporte.cerradas.filter((x) => x.etapa === 'perdida')) expect(c.motivo).toBeTruthy()
      }
    }
    // Las 3 cerradas de ejemplo se cierran al cargar los datos: están en el mes actual
    const { data: actual } = await dueno.db.rpc('reporte_oportunidades', { p_negocio: dueno.negocioId, p_mes: meses()[0], p_zona: ZONA })
    expect(actual.cerradas).toHaveLength(3)
  })
})

describe('guía de inicio', () => {
  it('marca cada misión según los datos reales (los canales demo no cuentan)', async () => {
    const { data, error } = await dueno.db.rpc('datos_guia', { p_negocio: dueno.negocioId })
    expect(error).toBeNull()
    expect(data).toEqual({
      datos_negocio: true,       // la Dueña tiene nombre y teléfono en su perfil
      llave_zernio: false,       // nadie ha comprobado la llave todavía
      canal_conectado: false,    // solo hay canales de demostración
      primer_mensaje: false,
      primera_respuesta: false,
      respuesta_rapida: true,
      oportunidad: true,
    })
  })
})

describe('modo demo (sin Zernio)', () => {
  it('simula un mensaje entrante, se responde sin Zernio y el "cliente" contesta solo', async () => {
    const { data: conversacionId, error } = await dueno.db.rpc('simular_mensaje_demo', { p_negocio: dueno.negocioId, p_texto: 'Hola, soy un cliente de demostración' })
    expect(error).toBeNull()

    const { data: conversacion } = await admin.from('conversaciones').select('*, canal:canales(es_demo)').eq('id', conversacionId).single()
    expect(conversacion).toMatchObject({ estado: 'abierta', agente_id: null, no_leidos: 1, ultimo_texto: 'Hola, soy un cliente de demostración' })
    expect(conversacion.canal.es_demo).toBe(true)

    const r = await funcion(dueno, 'zernio-enviar', { accion: 'enviar', conversacion_id: conversacionId, texto: '¡Hola! Te ayudo con gusto', clave: randomUUID() })
    expect(r.estado).toBe(200)
    expect(r.cuerpo.mensaje.estado).toBe('enviado')

    // Pasa solo a entregado y a leído, y luego llega la respuesta del "cliente"
    await esperar(async () => {
      const { data } = await admin.from('mensajes').select('estado').eq('id', r.cuerpo.mensaje.id).single()
      return data?.estado === 'leido'
    })
    await esperar(async () => {
      const { count } = await admin.from('mensajes').select('id', { count: 'exact', head: true }).eq('conversacion_id', conversacionId).eq('direccion', 'entrante')
      return (count ?? 0) >= 2
    })

    // Limpieza: se borra la conversación de la prueba y su contacto
    const contacto = conversacion.contacto_id
    await admin.from('conversaciones').delete().eq('id', conversacionId)
    await admin.from('contactos').delete().eq('id', contacto)
    await admin.from('notificaciones').delete().eq('enlace', `/conversaciones/${conversacionId}`)
  })

  it('activar y borrar el modo demo en un negocio sin canales', async () => {
    const otro = await entrar(USUARIOS.otro)
    await otro.db.rpc('borrar_demo', { p_negocio: otro.negocioId })
    expect((await otro.db.from('canales').select('id')).data).toEqual([])
    expect((await otro.db.from('conversaciones').select('id')).data).toEqual([])
    expect((await otro.db.from('contactos').select('id')).data).toEqual([])

    await otro.db.rpc('activar_demo', { p_negocio: otro.negocioId })
    const { data: canales } = await otro.db.from('canales').select('plataforma, es_demo').order('plataforma')
    // Un canal de demostración por cada red incluida
    expect(canales).toEqual(
      ['bluesky', 'facebook', 'instagram', 'telegram', 'tiktok', 'twitter', 'whatsapp'].map((plataforma) => ({ plataforma, es_demo: true })),
    )
    const { data: nueva } = await otro.db.rpc('simular_mensaje_demo', { p_negocio: otro.negocioId })
    expect((await otro.db.from('conversaciones').select('id')).data).toEqual([{ id: nueva }])
  })
})
