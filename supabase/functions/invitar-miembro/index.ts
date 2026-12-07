/**
 * ============================================================
 *  Función del servidor: invitar-miembro
 * ============================================================
 *  La llama la pantalla Equipo para invitar a alguien por correo.
 *
 *  Pasos:
 *   1) Crea la invitación en la base de datos COMO la persona que invita.
 *      La función SQL `invitar_miembro` revisa que tenga el permiso
 *      `equipo.gestionar` y aplica las reglas (ej: solo un Dueño invita Dueños).
 *   2) Si la persona invitada todavía no tiene cuenta, le envía el correo de
 *      invitación de Supabase Auth. Al abrir el enlace llega a /bienvenida,
 *      crea su contraseña y entra directo al negocio.
 *      Si ya tiene cuenta, la base de datos le deja un aviso en la campana.
 *
 *  ¿Por qué en el servidor? Enviar invitaciones necesita la llave de servicio
 *  (supabaseAdmin), que nunca debe estar en el navegador.
 *
 *  Correo en producción: el correo que trae Supabase solo llega a los
 *  miembros de tu equipo de Supabase. Para invitar a cualquier persona,
 *  configura un SMTP propio (ver README -> "Invitaciones por correo").
 * ============================================================
 */
import '@supabase/functions-js/edge-runtime.d.ts'
import { withSupabase } from '@supabase/server'

type Invitacion = {
  invitacion_id: string
  enviar_correo: boolean
  negocio_nombre: string
}

export default {
  // withSupabase revisa que quien llama tenga una sesión válida
  // y responde solo a las peticiones del navegador (CORS).
  fetch: withSupabase({ auth: 'user' }, async (req, ctx) => {
    if (req.method !== 'POST') {
      return Response.json({ error: 'Usa el método POST.' }, { status: 405 })
    }

    // Datos que envía la app
    const cuerpo = await req.json().catch(() => null)
    const negocioId = typeof cuerpo?.negocio_id === 'string' ? cuerpo.negocio_id : ''
    const email = typeof cuerpo?.email === 'string' ? cuerpo.email.trim().toLowerCase() : ''
    const rol = typeof cuerpo?.rol === 'string' ? cuerpo.rol : ''

    if (!negocioId || !email || !rol) {
      return Response.json({ error: 'Faltan datos: negocio, correo y rol.' }, { status: 400 })
    }

    // 1) Crear la invitación con los permisos de quien invita (respeta RLS y reglas)
    const { data, error } = await ctx.supabase
      .rpc('invitar_miembro', { p_negocio: negocioId, p_email: email, p_rol: rol })
      .single<Invitacion>()

    if (error || !data) {
      // Los mensajes de error de la base de datos ya vienen en español.
      const sinPermiso = error?.code === '42501'
      return Response.json(
        { error: error?.message ?? 'No se pudo crear la invitación.' },
        { status: sinPermiso ? 403 : 400 },
      )
    }

    // La persona ya tiene cuenta: el aviso le llega en la campana de la app.
    if (!data.enviar_correo) {
      return Response.json({ ok: true, correoEnviado: false })
    }

    // 2) Enviar el correo de invitación de Supabase Auth
    const origen = req.headers.get('origin')
    const { error: errorCorreo } = await ctx.supabaseAdmin.auth.admin.inviteUserByEmail(email, {
      // A dónde llega la persona al abrir el enlace (debe estar en "Redirect URLs" de Supabase)
      redirectTo: origen ? `${origen}/bienvenida` : undefined,
      // Datos de la cuenta nueva:
      //  - negocio_nombre: lo muestra la plantilla del correo ({{ .Data.negocio_nombre }})
      //  - invitacion: le indica a la base de datos que NO cree un negocio propio
      data: { negocio_nombre: data.negocio_nombre, invitacion: data.invitacion_id },
    })

    if (errorCorreo) {
      // Ya tiene una cuenta (sin confirmar): la invitación queda pendiente en la app.
      if (errorCorreo.code === 'email_exists') {
        return Response.json({ ok: true, correoEnviado: false })
      }

      // No se pudo enviar: cancelamos la invitación para no dejarla a medias.
      await ctx.supabase.rpc('cancelar_invitacion', { p_invitacion: data.invitacion_id })
      console.error('No se pudo enviar la invitación:', errorCorreo.code, errorCorreo.message)
      return Response.json({ error: mensajeDeError(errorCorreo.code) }, { status: 502 })
    }

    return Response.json({ ok: true, correoEnviado: true })
  }),
}

/** Convierte los errores de Supabase Auth en mensajes claros. */
function mensajeDeError(codigo?: string) {
  if (codigo === 'over_email_send_rate_limit') {
    return 'Se alcanzó el límite de correos por hora. Inténtalo más tarde.'
  }
  return 'No se pudo enviar el correo de invitación. Revisa la configuración de correo (SMTP) en Supabase.'
}
