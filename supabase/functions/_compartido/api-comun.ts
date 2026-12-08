/**
 * ============================================================
 *  Código compartido: API para conectar con otras apps
 * ============================================================
 *  (Módulo común a todas las apps de Viviendo de IA: este archivo va igual en app-base.)
 *
 *  Otra app, o una herramienta como n8n, Make o Zapier, usa la API con una
 *  llave que el Dueño crea en la pantalla Conexiones:
 *
 *      Authorization: Bearer via_...
 *
 *  Rutas comunes (dirección base: .../functions/v1/api):
 *    GET  /                -> qué app es y qué permite la llave
 *    GET  /contactos       -> buscar contactos (?telefono= ?email= ?buscar= ?limite=)
 *    GET  /contactos/{id}  -> un contacto
 *    POST /contactos       -> crear o encontrar un contacto por teléfono o correo
 *    POST /eventos         -> recibir un aviso de otra app (formato común)
 *    GET  /actividad       -> avisos recibidos de otras apps (?contacto_id=)
 *
 *  Cada app agrega sus propias rutas con `propias` (ver api/index.ts).
 *  Las llaves tienen permisos: "leer" para los GET y "escribir" para los POST.
 *  Cada llave solo ve los datos de su negocio.
 * ============================================================
 */

// deno-lint-ignore no-explicit-any
type Json = any

/** Cliente de Supabase con la llave de servicio (solo lo que se usa aquí). */
export type AdminApi = {
  // deno-lint-ignore no-explicit-any
  rpc: (funcion: string, argumentos?: Record<string, unknown>) => PromiseLike<{ data: any; error: { message: string; code?: string; hint?: string | null } | null }>
  // deno-lint-ignore no-explicit-any
  from: (tabla: string) => any
}

/** Lo que recibe cada ruta: quién llama y qué pidió. */
export type PedidoApi = {
  admin: AdminApi
  req: Request
  url: URL
  /** Partes de la ruta después de /api (ej: ['contactos', '12']). */
  ruta: string[]
  /** Negocio dueño de la llave. */
  negocio: string
  permisos: string[]
  /** Cuerpo del POST (null en los GET). */
  cuerpo: Json
}

export type OpcionesApi = {
  /** Nombre corto de la app (el mismo de privado.nombre_app()). */
  app: string
  /** Tabla donde esta app guarda a sus contactos o clientes, y los campos que muestra. null = no tiene. */
  contactos: { tabla: string; campos: string } | null
  /** Rutas propias de la app. Devuelve null si la ruta no es suya. */
  propias?: (pedido: PedidoApi) => Promise<Response | null>
}

export const errorApi = (estado: number, mensaje: string, codigo?: string | null) =>
  Response.json({ error: mensaje, ...(codigo ? { codigo } : {}) }, { status: estado })

/** Solo dígitos, para comparar teléfonos. */
export const digitos = (valor: unknown) => String(valor ?? '').replace(/\D/g, '').replace(/^00/, '')

const limiteDe = (url: URL) => Math.min(Math.max(Number(url.searchParams.get('limite')) || 50, 1), 200)
const sinComodines = (texto: string) => texto.replace(/[\\%_]/g, (c) => `\\${c}`)

/** Atiende una petición a la API: comprueba la llave y reparte a la ruta que toca. */
export async function atenderApi(req: Request, admin: AdminApi, opciones: OpcionesApi): Promise<Response> {
  const url = new URL(req.url)
  // La ruta llega como /api/contactos/12 (a veces con /functions/v1 delante)
  const partes = url.pathname.split('/').filter(Boolean)
  const ruta = partes.slice(partes.indexOf('api') + 1)

  // ---------- Llave ----------
  const llave = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '').trim()
  const validada = await admin.rpc('conexion_validar_llave', { p_llave: llave })
  if (validada.error || !validada.data) {
    return errorApi(401, 'La llave de API no es válida o fue revocada. Créala en la pantalla Conexiones.', 'llave_invalida')
  }
  const negocio: string = validada.data.negocio_id
  const permisos: string[] = validada.data.permisos ?? []
  const necesita = req.method === 'GET' ? 'leer' : 'escribir'
  if (!permisos.includes(necesita)) return errorApi(403, `Esta llave no tiene permiso para ${necesita}.`, 'sin_permiso')

  try {
    const cuerpo: Json = req.method === 'POST' ? await req.json().catch(() => null) : null
    if (req.method === 'POST' && (!cuerpo || typeof cuerpo !== 'object')) return errorApi(400, 'Envía los datos en formato JSON.')

    // ---------- GET / ----------
    if (req.method === 'GET' && ruta.length === 0) {
      return Response.json({ app: opciones.app, negocio_id: negocio, permisos })
    }

    // ---------- Contactos ----------
    if (ruta[0] === 'contactos') {
      const c = opciones.contactos
      if (!c) return errorApi(404, 'Esta app no tiene contactos.')
      if (req.method === 'GET' && ruta[1]) {
        const { data, error: sinLeer } = await admin.from(c.tabla).select(c.campos).eq('negocio_id', negocio).eq('id', Number(ruta[1])).maybeSingle()
        if (sinLeer) throw new Error(sinLeer.message)
        return data ? Response.json({ contacto: data }) : errorApi(404, 'No existe ese contacto.')
      }
      if (req.method === 'GET') {
        const telefono = digitos(url.searchParams.get('telefono'))
        const email = (url.searchParams.get('email') ?? '').trim()
        const buscar = (url.searchParams.get('buscar') ?? '').trim()
        let consulta = admin.from(c.tabla).select(c.campos).eq('negocio_id', negocio).order('id', { ascending: false })
        if (email) consulta = consulta.ilike('email', sinComodines(email))
        if (buscar) consulta = consulta.ilike('nombre', `%${sinComodines(buscar)}%`)
        // El teléfono se compara solo por sus dígitos (se guarda con espacios, guiones o "+")
        const { data, error: fallo } = await consulta.limit(telefono ? 2000 : limiteDe(url))
        if (fallo) throw new Error(fallo.message)
        const lista = telefono ? (data ?? []).filter((x: Json) => digitos(x.telefono) === telefono).slice(0, limiteDe(url)) : data ?? []
        return Response.json({ contactos: lista })
      }
      if (req.method === 'POST') {
        if (!digitos(cuerpo.telefono) && !String(cuerpo.email ?? '').trim()) return errorApi(400, 'Envía el teléfono o el correo del contacto.')
        const { data: id, error: fallo } = await admin.rpc('conexion_vincular_contacto', {
          p_negocio: negocio, p_nombre: cuerpo.nombre ?? null, p_telefono: cuerpo.telefono ?? null, p_email: cuerpo.email ?? null,
        })
        if (fallo || !id) throw new Error(fallo?.message ?? 'sin contacto')
        const { data, error: sinLeer } = await admin.from(c.tabla).select(c.campos).eq('id', id).single()
        if (sinLeer) throw new Error(sinLeer.message)
        return Response.json({ contacto: data })
      }
    }

    // ---------- Avisos de otras apps ----------
    if (ruta[0] === 'eventos' && req.method === 'POST') {
      const { data, error: fallo } = await admin.rpc('conexion_evento_entrante', { p_negocio: negocio, p_evento: cuerpo })
      if (fallo) return fallo.code === 'P0001' ? errorApi(400, fallo.message) : errorApi(500, 'No se pudo guardar el aviso.')
      return Response.json({ ok: true, ...data })
    }
    if (ruta[0] === 'actividad' && req.method === 'GET') {
      let consulta = admin
        .from('actividad_externa').select('id, app, tipo, contacto_id, contacto, titulo, detalle, fecha, datos, recibido_en')
        .eq('negocio_id', negocio).order('recibido_en', { ascending: false })
      const contacto = Number(url.searchParams.get('contacto_id'))
      if (contacto) consulta = consulta.eq('contacto_id', contacto)
      const { data, error: fallo } = await consulta.limit(limiteDe(url))
      if (fallo) throw new Error(fallo.message)
      return Response.json({ actividad: data ?? [] })
    }

    // ---------- Rutas propias de la app ----------
    const propia = await opciones.propias?.({ admin, req, url, ruta, negocio, permisos, cuerpo })
    return propia ?? errorApi(404, 'Esa ruta no existe en la API.')
  } catch (fallo) {
    console.error('api:', (fallo as Error).message)
    return errorApi(500, 'Ocurrió un error. Inténtalo de nuevo.')
  }
}
