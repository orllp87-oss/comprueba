/**
 * ============================================================
 *  Función del servidor: ia-responder
 * ============================================================
 *  Pide que la IA responda al último mensaje del cliente en una
 *  conversación de DEMOSTRACIÓN. La app la llama después de
 *  "Simular mensaje entrante", para poder probar la IA sin conectar
 *  un canal real.
 *
 *    POST { conversacion_id }
 *
 *  En los canales reales no hace falta: ahí la IA responde sola cuando
 *  Zernio avisa del mensaje nuevo (función zernio-webhook).
 *
 *  Seguridad:
 *   - Solo usuarios con sesión, y solo sobre conversaciones que pueden ver.
 *   - Solo canales de demostración: nadie puede usarla para escribirle
 *     a un cliente real.
 * ============================================================
 */
import '@supabase/functions-js/edge-runtime.d.ts'
import { withSupabase } from '@supabase/server'
import { responderUltimoConIA } from '../_compartido/responder-ia.ts'
import type { Admin } from '../_compartido/zernio.ts'

export default {
  fetch: withSupabase({ auth: 'user' }, async (req, ctx) => {
    if (req.method !== 'POST') {
      return Response.json({ error: 'Usa el método POST.' }, { status: 405 })
    }
    const cuerpo = await req.json().catch(() => null)
    const id = Number(cuerpo?.conversacion_id)

    // Se lee con los permisos de quien la pide (RLS)
    const { data: conversacion } = await ctx.supabase
      .from('conversaciones')
      .select('id, canal:canales(es_demo)')
      .eq('id', id)
      .maybeSingle()
    if (!conversacion) {
      return Response.json({ error: 'No tienes acceso a esta conversación.' }, { status: 403 })
    }
    // deno-lint-ignore no-explicit-any
    if (!(conversacion as any).canal?.es_demo) {
      return Response.json({ error: 'Solo disponible en conversaciones de demostración.' }, { status: 400 })
    }

    const resultado = await responderUltimoConIA(ctx.supabaseAdmin as unknown as Admin, id)
    return Response.json({ ok: true, resultado })
  }),
}
