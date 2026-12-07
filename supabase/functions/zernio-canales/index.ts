/**
 * ============================================================
 *  Función del servidor: zernio-canales (pantalla Canales, solo el Dueño)
 * ============================================================
 *  Acciones (POST con { accion, negocio_id, ... }):
 *    estado       -> ¿está la llave? ¿responde la API? ¿llegan webhooks?
 *    sincronizar  -> trae de Zernio las cuentas conectadas del negocio
 *    conectar     -> { plataforma } devuelve el enlace oficial de Zernio para
 *                    conectar una cuenta (GET /v1/connect/{platform})
 *
 *  Cada negocio de la app es un PERFIL de Zernio con externalId = id del negocio.
 *  Si falta ZERNIO_API_KEY, `estado` lo dice y el resto del CRM sigue funcionando.
 * ============================================================
 */
import '@supabase/functions-js/edge-runtime.d.ts'
import { withSupabase } from '@supabase/server'
import { asegurarPerfil, llamar, motivoDeError, PLATAFORMAS, sincronizarCuentas, zernio, ZERNIO_LLAVE, type Admin } from '../_compartido/zernio.ts'

export default {
  fetch: withSupabase({ auth: 'user' }, async (req, ctx) => {
    if (req.method !== 'POST') {
      return Response.json({ error: 'Usa el método POST.' }, { status: 405 })
    }
    const cuerpo = await req.json().catch(() => null)
    const negocioId = typeof cuerpo?.negocio_id === 'string' ? cuerpo.negocio_id : ''
    const admin = ctx.supabaseAdmin as unknown as Admin

    // Permiso: estado_integracion() corta con un error si la persona no tiene `canales.ver`
    const integracion = await ctx.supabase.rpc('estado_integracion', { p_negocio: negocioId })
    if (integracion.error) {
      return Response.json({ error: 'No tienes acceso a esta sección.' }, { status: 403 })
    }

    const urlProyecto = (Deno.env.get('SUPABASE_URL') ?? '').replace(/\/+$/, '')
    const base = {
      llave_configurada: Boolean(ZERNIO_LLAVE),
      secreto_webhook_configurado: Boolean(Deno.env.get('ZERNIO_WEBHOOK_SECRET')),
      respaldo_configurado: Boolean(Deno.env.get('CRON_SECRET')),
      url_webhook: `${urlProyecto}/functions/v1/zernio-webhook`,
    }

    try {
      switch (cuerpo?.accion) {
        // ---------- Estado ----------
        case 'estado': {
          let api: { ok: boolean; error: string | null } = { ok: false, error: null }
          if (ZERNIO_LLAVE) {
            // GET /v1/accounts/health: comprueba que la llave funciona
            const r = await zernio('GET', '/accounts/health')
            api = r.estado === 200 ? { ok: true, error: null } : { ok: false, error: motivoDeError(r) }
            if (api.ok) {
              await llamar(admin, 'zernio_guardar_integracion', { p_negocio: negocioId, p_datos: { llave_verificada: true } })
            }
          }
          const actual = await ctx.supabase.rpc('estado_integracion', { p_negocio: negocioId })
          return Response.json({ ok: true, ...base, api, integracion: actual.data ?? integracion.data })
        }

        // ---------- Traer las cuentas conectadas ----------
        case 'sincronizar': {
          if (!ZERNIO_LLAVE) return sinLlave()
          const perfil = await asegurarPerfil(admin, negocioId)
          await sincronizarCuentas(admin, negocioId, perfil)
          await llamar(admin, 'zernio_guardar_integracion', { p_negocio: negocioId, p_datos: { llave_verificada: true, ultimo_error: null } })
          return Response.json({ ok: true })
        }

        // ---------- Enlace para conectar una cuenta nueva ----------
        case 'conectar': {
          if (!ZERNIO_LLAVE) return sinLlave()
          const plataforma = String(cuerpo.plataforma ?? '')
          if (!PLATAFORMAS.includes(plataforma)) {
            return Response.json({ error: 'Ese canal no está disponible.' }, { status: 400 })
          }
          // Bluesky no tiene página de conexión: se conecta en el panel de Zernio con una
          // "contraseña de aplicación" (así esa contraseña nunca pasa por este CRM).
          if (plataforma === 'bluesky') {
            return Response.json(
              { error: 'Bluesky se conecta desde el panel de Zernio, con una contraseña de aplicación de Bluesky. Conéctalo ahí, en el perfil de tu negocio, y luego pulsa Actualizar.', codigo: 'desde_zernio' },
              { status: 400 },
            )
          }
          const perfil = await asegurarPerfil(admin, negocioId)

          // Telegram se conecta con un bot: Zernio entrega un código que se envía al bot.
          // GET /v1/connect/telegram?profileId=  ->  { code, expiresIn, botUsername, instructions[] }
          if (plataforma === 'telegram') {
            const t = await zernio('GET', '/connect/telegram', { consulta: { profileId: perfil }, esperarLimite: true })
            if (t.estado !== 200 || typeof t.cuerpo?.code !== 'string') {
              return Response.json({ error: motivoDeError(t) }, { status: 502 })
            }
            return Response.json({
              ok: true,
              telegram: {
                codigo: t.cuerpo.code,
                bot: typeof t.cuerpo.botUsername === 'string' ? t.cuerpo.botUsername : null,
                minutos: Math.round((Number(t.cuerpo.expiresIn) || 900) / 60),
                instrucciones: Array.isArray(t.cuerpo.instructions) ? t.cuerpo.instructions.filter((i: unknown) => typeof i === 'string') : [],
              },
            })
          }
          // Al terminar, Zernio devuelve a la persona a la pantalla Canales de esta app
          const origen = req.headers.get('origin')
          const r = await zernio('GET', `/connect/${plataforma}`, {
            consulta: { profileId: perfil, redirect_url: origen ? `${origen}/canales?conectado=${plataforma}` : undefined },
            esperarLimite: true,
          })
          if (r.estado !== 200 || typeof r.cuerpo?.authUrl !== 'string') {
            return Response.json({ error: motivoDeError(r) }, { status: 502 })
          }
          return Response.json({ ok: true, url: r.cuerpo.authUrl })
        }

        // ---------- Telegram: ¿ya llegó el código al bot? ----------
        case 'telegram_revisar': {
          if (!ZERNIO_LLAVE) return sinLlave()
          // PATCH /v1/connect/telegram?code=  ->  { status: 'pending' | 'connected' | 'expired' }
          const t = await zernio('PATCH', '/connect/telegram', { consulta: { code: String(cuerpo.codigo ?? '') }, esperarLimite: true })
          if (t.estado !== 200) return Response.json({ error: motivoDeError(t) }, { status: 502 })
          const estado = String(t.cuerpo?.status ?? 'pending')
          if (estado === 'connected') {
            const perfil = await asegurarPerfil(admin, negocioId)
            await sincronizarCuentas(admin, negocioId, perfil)
          }
          return Response.json({ ok: true, estado })
        }

        default:
          return Response.json({ error: 'Acción no reconocida.' }, { status: 400 })
      }
    } catch (error) {
      console.error('zernio-canales:', (error as Error).message)
      return Response.json({ error: (error as Error).message || 'No se pudo completar la acción.' }, { status: 502 })
    }
  }),
}

function sinLlave() {
  return Response.json(
    { error: 'Falta configurar la llave de Zernio (ZERNIO_API_KEY) en los secrets de Supabase.', codigo: 'sin_llave' },
    { status: 400 },
  )
}
