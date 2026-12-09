/**
 * ============================================================
 *  Función del servidor: api (API para conectar con otras apps)
 * ============================================================
 *  Las rutas comunes a todas las apps (contactos, avisos y actividad) y la
 *  comprobación de la llave están en ../_compartido/api-comun.ts.
 *
 *  Ruta propia de Tratto:
 *    POST /mensajes  { contacto_id | telefono, texto }
 *         Le envía un mensaje al contacto por su conversación abierta. Respeta
 *         la ventana de cada red (igual que el chat). Con la cabecera
 *         Idempotency-Key (un UUID) el mismo pedido no se envía dos veces.
 * ============================================================
 */
import '@supabase/functions-js/edge-runtime.d.ts'
import { withSupabase } from '@supabase/server'
import { atenderApi, digitos, errorApi, type AdminApi, type PedidoApi } from '../_compartido/api-comun.ts'
import { despachar, type DatosEnvio } from '../_compartido/envio.ts'
import type { Admin } from '../_compartido/zernio.ts'

const esUuid = (valor: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(valor)

export default {
  fetch: withSupabase({ auth: 'none' }, (req, ctx) =>
    atenderApi(req, ctx.supabaseAdmin as unknown as AdminApi, {
      app: 'tratto',
      contactos: { tabla: 'contactos', campos: 'id, nombre, telefono, email, notas, creado_en' },
      propias: rutasDeTratto,
    }),
  ),
}

async function rutasDeTratto({ admin, req, ruta, negocio, cuerpo }: PedidoApi): Promise<Response | null> {
  if (ruta[0] !== 'mensajes' || req.method !== 'POST') return null

  let contactoId = Number(cuerpo.contacto_id) || 0
  if (!contactoId && digitos(cuerpo.telefono)) {
    const { data } = await admin.from('contactos').select('id, telefono').eq('negocio_id', negocio).not('telefono', 'is', null).limit(2000)
    // deno-lint-ignore no-explicit-any
    contactoId = (data ?? []).find((c: any) => digitos(c.telefono) === digitos(cuerpo.telefono))?.id ?? 0
  }
  if (!contactoId) return errorApi(404, 'No encontramos a ese contacto. Envía su contacto_id o su teléfono.', 'sin_contacto')

  // La misma clave no envía dos veces (cabecera Idempotency-Key, un UUID)
  const cabecera = (req.headers.get('idempotency-key') ?? '').trim()
  if (cabecera && !esUuid(cabecera)) return errorApi(400, 'La cabecera Idempotency-Key debe ser un UUID.')
  const preparado = await admin.rpc('zernio_preparar_envio_api', {
    p_negocio: negocio, p_contacto: contactoId, p_texto: typeof cuerpo.texto === 'string' ? cuerpo.texto : '', p_clave: cabecera || crypto.randomUUID(),
  })
  if (preparado.error) {
    const propio = preparado.error.code === 'P0001'
    return errorApi(propio ? 409 : 500, propio ? preparado.error.message : 'No se pudo enviar el mensaje.', preparado.error.hint)
  }
  const mensaje = await despachar(admin as unknown as Admin, preparado.data as DatosEnvio, { sinRespuestaDemo: true })
  return Response.json({
    ok: mensaje.estado !== 'fallo',
    mensaje: { id: mensaje.id, estado: mensaje.estado, error: mensaje.error ?? null, conversacion_id: mensaje.conversacion_id },
  })
}
