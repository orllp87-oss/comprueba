import { createHmac } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  admin, conversacionDe, entrar, escenarioNuevo, esperar, eventoRecibido, limpiar, unico, URL_SUPABASE, USUARIOS, webhook, zernioFalso,
  type Sesion,
} from './ayuda'
import { PUERTO } from './zernio-falso'

/**
 * Conexiones: que las apps se hablen entre sí.
 *  - llaves de API (solo el Dueño las crea; se pueden limitar y revocar);
 *  - API para otras apps: contactos, avisos que llegan y envío de mensajes;
 *  - avisos que salen (webhooks), firmados y con reintentos.
 */
let dueno: Sesion
let agente: Sesion
const cuenta = unico('cuenta-conex')
/** Dirección de la "otra app" (el servidor de pruebas), vista desde la base de datos. */
const OTRA_APP = `http://host.docker.internal:${PUERTO}/otra-app/avisos`

/** Llama a la API con una llave. */
async function api(llave: string, metodo: string, ruta: string, cuerpo?: unknown, cabeceras: Record<string, string> = {}) {
  const r = await fetch(`${URL_SUPABASE}/functions/v1/api${ruta}`, {
    method: metodo,
    headers: { Authorization: `Bearer ${llave}`, ...(cuerpo ? { 'Content-Type': 'application/json' } : {}), ...cabeceras },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  })
  return { estado: r.status, cuerpo: await r.json().catch(() => null) }
}

async function crearLlave(permisos: string[]) {
  const { data, error } = await dueno.db.rpc('crear_llave_api', { p_negocio: dueno.negocioId, p_nombre: unico('prueba'), p_permisos: permisos })
  expect(error).toBeNull()
  return data as { id: number; llave: string }
}

const telefonoNuevo = () => `5939${String(Date.now()).slice(-6)}${Math.floor(Math.random() * 90 + 10)}`

beforeAll(async () => {
  dueno = await entrar(USUARIOS.dueno)
  agente = await entrar(USUARIOS.agente1)
  await zernioFalso.reiniciar()
})

afterAll(async () => {
  await admin.from('webhooks_salientes').delete().eq('negocio_id', dueno.negocioId)
  await admin.from('eventos_salientes').delete().eq('negocio_id', dueno.negocioId)
  await admin.from('llaves_api').delete().eq('negocio_id', dueno.negocioId)
  await admin.from('actividad_externa').delete().eq('negocio_id', dueno.negocioId)
  await admin.from('contactos').delete().eq('negocio_id', dueno.negocioId).like('nombre', 'Conexión %')
  await limpiar(cuenta)
  await zernioFalso.reiniciar()
})

describe('llaves de API', () => {
  it('solo el Dueño las crea; la llave se ve una vez y se guarda solo su huella', async () => {
    const delAgente = await agente.db.rpc('crear_llave_api', { p_negocio: dueno.negocioId, p_nombre: 'No', p_permisos: ['leer'] })
    expect(delAgente.error).not.toBeNull()

    const { id, llave } = await crearLlave(['leer'])
    expect(llave).toMatch(/^via_[0-9a-f]{64}$/)
    const { data: fila } = await dueno.db.from('llaves_api').select('id, prefijo, permisos, revocada_en').eq('id', id).single()
    expect(fila).toEqual({ id, prefijo: llave.slice(0, 12), permisos: ['leer'], revocada_en: null })
    // La huella no se puede leer desde la app, y el Agente no ve las llaves
    expect((await dueno.db.from('llaves_api').select('huella').eq('id', id)).error).not.toBeNull()
    expect((await agente.db.from('llaves_api').select('id').eq('id', id)).data).toEqual([])
    const { data: guardada } = await admin.from('llaves_api').select('huella').eq('id', id).single()
    expect(guardada!.huella).not.toContain(llave.slice(4, 20))
  })

  it('sin llave no se entra; una llave de solo lectura no escribe; revocada deja de funcionar', async () => {
    expect((await api('via_' + '0'.repeat(64), 'GET', '/contactos')).estado).toBe(401)
    expect((await api('', 'GET', '/contactos')).estado).toBe(401)

    const { id, llave } = await crearLlave(['leer'])
    const inicio = await api(llave, 'GET', '/')
    expect(inicio.cuerpo).toEqual({ app: 'tratto', negocio_id: dueno.negocioId, permisos: ['leer'] })
    expect((await api(llave, 'POST', '/contactos', { nombre: 'X', telefono: '+593900000001' })).estado).toBe(403)

    expect((await agente.db.rpc('revocar_llave_api', { p_llave: id })).error).not.toBeNull()
    expect((await dueno.db.rpc('revocar_llave_api', { p_llave: id })).error).toBeNull()
    expect((await api(llave, 'GET', '/contactos')).estado).toBe(401)
  })
})

describe('API: contactos y avisos de otras apps', () => {
  it('el mismo teléfono es siempre el mismo contacto, aunque llegue escrito de otra forma', async () => {
    const { llave } = await crearLlave(['leer', 'escribir'])
    const telefono = telefonoNuevo()
    const creado = await api(llave, 'POST', '/contactos', { nombre: 'Conexión Uno', telefono: `+${telefono}`, email: 'UNO@ejemplo.test' })
    expect(creado.estado).toBe(200)
    expect(creado.cuerpo.contacto).toMatchObject({ nombre: 'Conexión Uno', telefono: `+${telefono}`, email: 'uno@ejemplo.test' })

    const otraVez = await api(llave, 'POST', '/contactos', { nombre: 'Otro nombre', telefono: `00${telefono.slice(0, 3)} ${telefono.slice(3, 6)}-${telefono.slice(6)}` })
    expect(otraVez.cuerpo.contacto.id).toBe(creado.cuerpo.contacto.id)
    expect(otraVez.cuerpo.contacto.nombre).toBe('Conexión Uno')

    const buscado = await api(llave, 'GET', `/contactos?telefono=${telefono}`)
    expect(buscado.cuerpo.contactos.map((c: { id: number }) => c.id)).toEqual([creado.cuerpo.contacto.id])
    expect((await api(llave, 'GET', `/contactos/${creado.cuerpo.contacto.id}`)).cuerpo.contacto.email).toBe('uno@ejemplo.test')
    // Una llave nunca ve contactos de otro negocio
    const { data: ajeno } = await admin.from('contactos').select('id').neq('negocio_id', dueno.negocioId).limit(1).maybeSingle()
    if (ajeno) expect((await api(llave, 'GET', `/contactos/${ajeno.id}`)).estado).toBe(404)
  })

  it('un aviso de otra app queda guardado junto al contacto, una sola vez, y avisa a su agente', async () => {
    const { llave } = await crearLlave(['leer', 'escribir'])
    // Un cliente con una conversación abierta, asignada al Agente
    const e = escenarioNuevo(dueno.negocioId, cuenta)
    await webhook(eventoRecibido(e, 'Hola, quiero una cita'))
    const conversacion = await esperar(() => conversacionDe(e))
    await admin.from('conversaciones').update({ agente_id: agente.usuarioId }).eq('id', conversacion.id)

    const aviso = {
      id: unico('evt'), tipo: 'cita.agendada', app: 'agenda', creado_en: new Date().toISOString(),
      datos: { contacto: { nombre: e.nombre, telefono: `+${e.telefono}` }, titulo: 'Cita agendada: Corte de cabello', detalle: 'Con Laura', fecha: '2027-01-15T15:00:00Z' },
    }
    const recibido = await api(llave, 'POST', '/eventos', aviso)
    expect(recibido.estado).toBe(200)
    expect(recibido.cuerpo).toMatchObject({ ok: true, nuevo: true, contacto_id: conversacion.contacto_id })
    // Repetido (un reintento de la otra app): no se duplica
    expect((await api(llave, 'POST', '/eventos', aviso)).cuerpo).toMatchObject({ ok: true, nuevo: false })
    expect((await api(llave, 'POST', '/eventos', { tipo: 'sin.id' })).estado).toBe(400)

    // El Agente la ve porque puede ver al contacto, y recibió el aviso en la campana
    const { data: actividad } = await agente.db.from('actividad_externa').select('app, tipo, titulo, fecha').eq('contacto_id', conversacion.contacto_id)
    expect(actividad).toEqual([{ app: 'agenda', tipo: 'cita.agendada', titulo: 'Cita agendada: Corte de cabello', fecha: '2027-01-15T15:00:00+00:00' }])
    const { data: avisos } = await admin.from('notificaciones').select('usuario_id').eq('titulo', 'Cita agendada: Corte de cabello').eq('enlace', `/conversaciones/${conversacion.id}`)
    expect(avisos).toEqual([{ usuario_id: agente.usuarioId }])
    expect((await api(llave, 'GET', `/actividad?contacto_id=${conversacion.contacto_id}`)).cuerpo.actividad).toHaveLength(1)
  })

  it('otra app envía un mensaje al contacto por su conversación abierta, una sola vez', async () => {
    const { llave } = await crearLlave(['escribir'])
    const e = escenarioNuevo(dueno.negocioId, cuenta)
    await webhook(eventoRecibido(e, '¿Me confirman la cita?'))
    const conversacion = await esperar(() => conversacionDe(e))

    const clave = crypto.randomUUID()
    const cuerpo = { telefono: `+${e.telefono}`, texto: 'Tu cita quedó confirmada para el viernes a las 10:00.' }
    const enviado = await api(llave, 'POST', '/mensajes', cuerpo, { 'Idempotency-Key': clave })
    expect(enviado.estado).toBe(200)
    expect(enviado.cuerpo).toMatchObject({ ok: true, mensaje: { estado: 'enviado', conversacion_id: conversacion.id } })
    // La misma clave (un reintento) no vuelve a enviar
    await api(llave, 'POST', '/mensajes', cuerpo, { 'Idempotency-Key': clave })
    const { registro } = await zernioFalso.estado()
    const envios = registro.filter((r: { metodo: string; ruta: string; cuerpo: { message?: string } }) =>
      r.metodo === 'POST' && r.ruta.endsWith(`/${e.conversacion}/messages`) && r.cuerpo?.message === cuerpo.texto)
    expect(envios).toHaveLength(1)
    expect(envios[0].cuerpo.message).toBe(cuerpo.texto)

    // Sin conversación abierta, o fuera de las 24 horas de WhatsApp, no se puede escribir
    await admin.from('conversaciones').update({ ultimo_entrante_en: new Date(Date.now() - 30 * 3600_000).toISOString() }).eq('id', conversacion.id)
    const tarde = await api(llave, 'POST', '/mensajes', cuerpo)
    expect(tarde.estado).toBe(409)
    expect(tarde.cuerpo.codigo).toBe('ventana_cerrada')
    expect((await api(llave, 'POST', '/mensajes', { telefono: '+593911111111', texto: 'Hola' })).estado).toBe(404)
  })
})

describe('avisos a otras apps (webhooks)', () => {
  it('avisa lo que pasa con el formato común, firmado con el secreto, y marca la entrega', async () => {
    // El Agente no puede crear avisos
    expect((await agente.db.from('webhooks_salientes').insert({ negocio_id: dueno.negocioId, nombre: 'No', url: OTRA_APP })).error).not.toBeNull()
    // Solo direcciones seguras
    expect((await dueno.db.from('webhooks_salientes').insert({ negocio_id: dueno.negocioId, nombre: 'Insegura', url: 'http://ejemplo.com/x' })).error).not.toBeNull()

    const { data: aviso, error } = await dueno.db
      .from('webhooks_salientes')
      .insert({ negocio_id: dueno.negocioId, nombre: 'Agenda', url: OTRA_APP, llave_destino: 'via_llave-de-la-otra-app', eventos: ['contacto.creado'] })
      .select('id, secreto').single()
    expect(error).toBeNull()

    // Pasa algo en el CRM: llega un contacto nuevo
    const { llave } = await crearLlave(['escribir'])
    const telefono = telefonoNuevo()
    await api(llave, 'POST', '/contactos', { nombre: 'Conexión Aviso', telefono: `+${telefono}` })

    const recibido = await esperar(async () => {
      const { avisos } = await zernioFalso.estado()
      return avisos.find((a: { cuerpo: { datos?: { contacto?: { telefono?: string } } } }) => a.cuerpo?.datos?.contacto?.telefono === `+${telefono}`)
    }, 15_000)
    expect(recibido.cuerpo).toMatchObject({ tipo: 'contacto.creado', app: 'tratto', negocio_id: dueno.negocioId, datos: { contacto: { nombre: 'Conexión Aviso' } } })
    expect(recibido.cabeceras['x-via-evento']).toBe('contacto.creado')
    expect(recibido.cabeceras['x-via-id']).toBe(recibido.cuerpo.id)
    expect(recibido.cabeceras.authorization).toBe('Bearer via_llave-de-la-otra-app')
    // La firma es el HMAC-SHA256 del cuerpo, tal como llegó, con el secreto del aviso
    expect(recibido.cabeceras['x-via-firma']).toBe(`sha256=${createHmac('sha256', aviso!.secreto).update(recibido.crudo).digest('hex')}`)

    // Los eventos que no pidió no le llegan (este aviso solo quería contacto.creado)
    await admin.from('contactos').update({ nombre: 'Conexión Aviso 2' }).eq('telefono', `+${telefono}`)

    await esperar(async () => {
      await admin.rpc('conexion_revisar_entregas')
      const { data } = await admin.from('entregas_webhook').select('estado, codigo, intentos').eq('webhook_id', aviso!.id)
      return data?.length === 1 && data[0].estado === 'entregado' ? data : null
    }, 15_000)
    const { data: estado } = await dueno.db.from('webhooks_salientes').select('ultimo_estado, ultimo_error').eq('id', aviso!.id).single()
    expect(estado).toEqual({ ultimo_estado: 200, ultimo_error: null })
    expect((await zernioFalso.estado()).avisos.filter((a: { cuerpo: { tipo: string } }) => a.cuerpo?.tipo === 'contacto.actualizado')).toHaveLength(0)
  })

  it('si la otra app falla, queda anotado y se reintenta más tarde; "Enviar prueba" manda un aviso de ejemplo', async () => {
    const { data: aviso } = await dueno.db
      .from('webhooks_salientes').insert({ negocio_id: dueno.negocioId, nombre: 'Con falla', url: `${OTRA_APP}?falla=1` }).select('id').single()
    expect((await agente.db.rpc('probar_webhook', { p_webhook: aviso!.id })).error).not.toBeNull()
    const prueba = await dueno.db.rpc('probar_webhook', { p_webhook: aviso!.id })
    expect(prueba.error).toBeNull()

    await esperar(async () => (await zernioFalso.estado()).avisos.find((a: { cuerpo: { id: string } }) => a.cuerpo?.id === prueba.data), 15_000)
    const entrega = await esperar(async () => {
      await admin.rpc('conexion_revisar_entregas')
      const { data } = await admin.from('entregas_webhook').select('estado, codigo, intentos, error, proximo_intento_en').eq('webhook_id', aviso!.id).single()
      return data?.estado === 'pendiente' ? data : null
    }, 15_000)
    expect(entrega).toMatchObject({ codigo: 500, intentos: 1, error: 'La otra app respondió con el código 500.' })
    expect(new Date(entrega.proximo_intento_en).getTime()).toBeGreaterThan(Date.now() + 30_000)
    const { data: estado } = await dueno.db.from('webhooks_salientes').select('ultimo_estado').eq('id', aviso!.id).single()
    expect(estado!.ultimo_estado).toBe(500)
  })
})
