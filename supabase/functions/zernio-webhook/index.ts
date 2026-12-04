/**
 * ============================================================
 *  Función del servidor: zernio-webhook (la llama Zernio, sin login)
 * ============================================================
 *  Recibe los avisos de Zernio: mensajes nuevos, estados de entrega,
 *  conversaciones nuevas y cuentas conectadas o desconectadas.
 *
 *  Pasos (PRD, sección 4):
 *   1) Verifica la firma. La cabecera X-Zernio-Signature es un HMAC-SHA256 en
 *      hexadecimal del cuerpo TAL CUAL llegó, hecho con ZERNIO_WEBHOOK_SECRET.
 *      Si no coincide: responde 401 y no guarda nada. La comparación tarda
 *      siempre lo mismo (tiempo constante).
 *   2) Descarta repetidos: Zernio entrega cada evento "al menos una vez".
 *      Guardamos su `id` en `eventos_zernio`; si ya estaba, respondemos 200.
 *   3) Procesa el evento y responde 200 en menos de 5 segundos. Si procesarlo
 *      se demora o falla, queda guardado y el respaldo lo vuelve a intentar.
 *
 *  En Zernio registra esta dirección como webhook:
 *    https://TU-PROYECTO.supabase.co/functions/v1/zernio-webhook
 *  con los eventos: message.received, message.sent, message.delivered,
 *  message.read, message.failed, conversation.started, reaction.received,
 *  account.connected y account.disconnected.
 * ============================================================
 */
import '@supabase/functions-js/edge-runtime.d.ts'
import { withSupabase } from '@supabase/server'
import { enSegundoPlano, responderConIA } from '../_compartido/responder-ia.ts'
import { llamar, origenDelEvento, procesarEvento, type Admin } from '../_compartido/zernio.ts'

/** Tiempo máximo que esperamos antes de responderle a Zernio (pide menos de 5 s). */
const ESPERA_MAXIMA_MS = 3500

const codificador = new TextEncoder()

/** HMAC-SHA256 del cuerpo, en hexadecimal. */
async function firmar(secreto: string, cuerpo: string): Promise<string> {
  const llave = await crypto.subtle.importKey('raw', codificador.encode(secreto), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const firma = await crypto.subtle.sign('HMAC', llave, codificador.encode(cuerpo))
  return [...new Uint8Array(firma)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** Compara dos textos tardando siempre lo mismo (no revela en qué letra difieren). */
function igualesEnTiempoConstante(a: string, b: string): boolean {
  const bytesA = codificador.encode(a)
  const bytesB = codificador.encode(b)
  let diferencia = bytesA.length ^ bytesB.length
  for (let i = 0; i < bytesA.length; i++) {
    diferencia |= bytesA[i] ^ bytesB[i % Math.max(bytesB.length, 1)]
  }
  return diferencia === 0
}

export default {
  fetch: withSupabase({ auth: 'none' }, async (req, ctx) => {
    if (req.method !== 'POST') {
      return Response.json({ error: 'Usa el método POST.' }, { status: 405 })
    }

    const secreto = Deno.env.get('ZERNIO_WEBHOOK_SECRET')
    if (!secreto) {
      console.error('zernio-webhook: falta el secret ZERNIO_WEBHOOK_SECRET. No se acepta ningún evento.')
      return Response.json({ error: 'Falta configurar ZERNIO_WEBHOOK_SECRET.' }, { status: 500 })
    }

    // 1) Firma: se calcula sobre el cuerpo crudo, antes de leerlo como JSON
    const cuerpo = await req.text()
    const firmaRecibida = (req.headers.get('x-zernio-signature') ?? '').trim().toLowerCase()
    const firmaEsperada = await firmar(secreto, cuerpo)
    if (!firmaRecibida || !igualesEnTiempoConstante(firmaRecibida, firmaEsperada)) {
      // Registro de errores: Supabase -> Edge Functions -> zernio-webhook -> Logs
      console.error('zernio-webhook: firma inválida. Evento rechazado.', {
        evento: req.headers.get('x-zernio-event'),
        id: req.headers.get('x-zernio-event-id'),
      })
      return Response.json({ error: 'Firma inválida.' }, { status: 401 })
    }

    let evento
    try {
      evento = JSON.parse(cuerpo)
    } catch {
      return Response.json({ error: 'El cuerpo no es JSON válido.' }, { status: 400 })
    }
    const id = typeof evento?.id === 'string' && evento.id ? evento.id : req.headers.get('x-zernio-event-id')
    const tipo = typeof evento?.event === 'string' ? evento.event : ''
    if (!id || !tipo) {
      return Response.json({ error: 'Al evento le falta el id o el tipo.' }, { status: 400 })
    }

    const admin = ctx.supabaseAdmin as unknown as Admin

    // 2) ¿De qué negocio es? ¿Ya lo habíamos recibido?
    const { externalId, cuenta } = origenDelEvento(evento)
    let negocio: string | null = null
    try {
      negocio = await llamar(admin, 'zernio_resolver_negocio', { p_external_id: externalId, p_cuenta: cuenta })
      const esNuevo = await llamar(admin, 'zernio_registrar_evento', { p_id: id, p_tipo: tipo, p_negocio: negocio, p_datos: evento })
      if (!esNuevo) {
        return Response.json({ ok: true, repetido: true })
      }
    } catch (error) {
      // No se pudo guardar: respondemos 500 para que Zernio lo reintente más tarde
      console.error('zernio-webhook: no se pudo guardar el evento', id, (error as Error).message)
      return Response.json({ error: 'No se pudo guardar el evento.' }, { status: 500 })
    }

    // 3) Procesar. El evento ya está guardado: si esto falla, el respaldo lo reintenta.
    const trabajo = procesarEvento(admin, negocio, evento, (conversacion, mensaje) =>
      // La IA responde en segundo plano: no demora la respuesta a Zernio
      enSegundoPlano(responderConIA(admin, conversacion, mensaje)),
    )
      .then(() => llamar(admin, 'zernio_evento_procesado', { p_id: id, p_error: null }))
      .catch(async (error: Error) => {
        console.error('zernio-webhook: error al procesar', id, tipo, error.message)
        await llamar(admin, 'zernio_evento_procesado', { p_id: id, p_error: error.message }).catch(() => undefined)
      })

    const aTiempo = await Promise.race([
      trabajo.then(() => true),
      new Promise<boolean>((listo) => setTimeout(() => listo(false), ESPERA_MAXIMA_MS)),
    ])
    if (!aTiempo) {
      // Sigue en segundo plano sin demorar la respuesta
      // deno-lint-ignore no-explicit-any
      ;(globalThis as any).EdgeRuntime?.waitUntil?.(trabajo)
    }

    return Response.json({ ok: true })
  }),
}
