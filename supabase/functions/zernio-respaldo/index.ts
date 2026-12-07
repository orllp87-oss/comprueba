/**
 * ============================================================
 *  Función del servidor: zernio-respaldo (se ejecuta cada 15 minutos)
 * ============================================================
 *  Red de seguridad para no perder mensajes si el webhook se cae un rato.
 *  Por cada negocio conectado a Zernio:
 *   1) Actualiza el estado de sus cuentas (conectada / desconectada).
 *   2) Lista las conversaciones que cambiaron desde la última vez
 *      (GET /v1/inbox/conversations?updatedSince=...) y trae los mensajes que
 *      el webhook no entregó. Los que ya estaban no se duplican.
 *   3) Revisa `meta.accountsFailed`: si Zernio no pudo consultar una cuenta,
 *      avisa al Dueño.
 *  Al final vuelve a intentar los eventos del webhook que quedaron sin procesar.
 *
 *  Quién la llama: la base de datos, con pg_cron (ver la migración de funciones
 *  y el README -> "Respaldo cada 15 minutos"). Va protegida con el secret
 *  CRON_SECRET, que debe llegar en la cabecera x-cron-secret.
 * ============================================================
 */
import '@supabase/functions-js/edge-runtime.d.ts'
import { enSegundoPlano, responderConIA } from '../_compartido/responder-ia.ts'
import { withSupabase } from '@supabase/server'
import {
  adjuntosDeZernio,
  asegurarPerfil,
  estadoDeEntrega,
  llamar,
  motivoDeError,
  origenDelEvento,
  PLATAFORMAS,
  procesarEvento,
  sincronizarCuentas,
  zernio,
  ZERNIO_LLAVE,
  type Admin,
} from '../_compartido/zernio.ts'

// deno-lint-ignore no-explicit-any
type Json = any

/** Máximo de páginas de conversaciones por negocio en cada ejecución (100 por página). */
const MAX_PAGINAS = 5
/** Los mensajes recuperados con más de este tiempo entran como historial (sin avisos ni no leídos). */
const HISTORIAL_MS = 24 * 60 * 60 * 1000

export default {
  fetch: withSupabase({ auth: 'none' }, async (req, ctx) => {
    const secreto = Deno.env.get('CRON_SECRET')
    if (!secreto) {
      return Response.json({ error: 'Falta configurar el secret CRON_SECRET.' }, { status: 500 })
    }
    if (req.headers.get('x-cron-secret') !== secreto) {
      return Response.json({ error: 'No autorizado.' }, { status: 401 })
    }

    const admin = ctx.supabaseAdmin as unknown as Admin
    const cuerpo = await req.json().catch(() => null)
    const resumen = { negocios: 0, mensajes_recuperados: 0, eventos_reprocesados: 0, errores: [] as string[] }

    // ---------- 1) Mensajes que el webhook no entregó ----------
    if (ZERNIO_LLAVE) {
      const negocios: Json[] = (await llamar(admin, 'zernio_negocios_conectados')) ?? []
      for (const n of negocios) {
        // (En las pruebas se puede pedir un solo negocio)
        if (cuerpo?.negocio_id && cuerpo.negocio_id !== n.negocio_id) continue
        resumen.negocios++
        try {
          resumen.mensajes_recuperados += await respaldarNegocio(admin, n)
          await llamar(admin, 'zernio_guardar_integracion', { p_negocio: n.negocio_id, p_datos: { sincronizado: true, ultimo_error: null } })
        } catch (error) {
          const mensaje = (error as Error).message
          console.error('zernio-respaldo:', n.negocio_id, mensaje)
          resumen.errores.push(mensaje)
          await llamar(admin, 'zernio_guardar_integracion', { p_negocio: n.negocio_id, p_datos: { ultimo_error: mensaje } }).catch(() => undefined)
        }
      }
    }

    // ---------- 2) Eventos del webhook que quedaron sin procesar ----------
    const pendientes: Json[] = (await llamar(admin, 'zernio_eventos_pendientes')) ?? []
    for (const evento of pendientes) {
      try {
        const { externalId, cuenta } = origenDelEvento(evento.datos)
        const negocio = await llamar(admin, 'zernio_resolver_negocio', { p_external_id: externalId, p_cuenta: cuenta })
        await procesarEvento(admin, negocio, evento.datos, (conversacion, mensaje) =>
          enSegundoPlano(responderConIA(admin, conversacion, mensaje)),
        )
        await llamar(admin, 'zernio_evento_procesado', { p_id: evento.id_evento, p_error: null })
        resumen.eventos_reprocesados++
      } catch (error) {
        await llamar(admin, 'zernio_evento_procesado', { p_id: evento.id_evento, p_error: (error as Error).message }).catch(() => undefined)
      }
    }

    return Response.json({ ok: true, ...resumen })
  }),
}

/** Trae lo que falte de un negocio. Devuelve cuántos mensajes nuevos guardó. */
async function respaldarNegocio(admin: Admin, n: { negocio_id: string; sincronizado_hasta: string | null }): Promise<number> {
  const perfil = await asegurarPerfil(admin, n.negocio_id)
  await sincronizarCuentas(admin, n.negocio_id, perfil)

  // La primera vez se revisan las últimas 24 horas
  const desde = n.sincronizado_hasta ?? new Date(Date.now() - HISTORIAL_MS).toISOString()
  let cursor: string | null = null
  let siguienteDesde: string | null = null
  let cuentasConFalla = 0
  let nuevos = 0

  for (let pagina = 0; pagina < MAX_PAGINAS; pagina++) {
    const r = await zernio('GET', '/inbox/conversations', {
      consulta: { profileId: perfil, updatedSince: desde, limit: 100, cursor },
      esperarLimite: true,
    })
    if (r.estado !== 200 || !Array.isArray(r.cuerpo?.data)) throw new Error(motivoDeError(r))

    // Cuentas que Zernio no pudo consultar: se avisa al Dueño
    cuentasConFalla += Number(r.cuerpo.meta?.accountsFailed) || 0
    for (const falla of r.cuerpo.meta?.failedAccounts ?? []) {
      await llamar(admin, 'zernio_avisar_cuenta_con_falla', {
        p_negocio: n.negocio_id,
        p_cuenta: String(falla?.accountId ?? ''),
        p_detalle: String(falla?.error ?? falla?.code ?? ''),
      })
    }

    for (const conversacion of r.cuerpo.data) {
      if (!PLATAFORMAS.includes(conversacion?.platform) || !conversacion.id || !conversacion.accountId) continue
      nuevos += await respaldarConversacion(admin, n.negocio_id, conversacion)
    }

    siguienteDesde = r.cuerpo.sync?.nextUpdatedSince ?? siguienteDesde
    cursor = r.cuerpo.pagination?.hasMore ? r.cuerpo.pagination.nextCursor : null
    if (!cursor) break
  }

  // Si alguna cuenta falló, no avanzamos: la próxima vez se revisa el mismo tramo
  if (siguienteDesde && cuentasConFalla === 0 && !cursor) {
    await llamar(admin, 'zernio_guardar_integracion', { p_negocio: n.negocio_id, p_datos: { sincronizado_hasta: siguienteDesde } })
  }
  return nuevos
}

/** Guarda los mensajes de una conversación que todavía no estaban en el CRM. */
async function respaldarConversacion(admin: Admin, negocio: string, conversacion: Json): Promise<number> {
  const r = await zernio('GET', `/inbox/conversations/${encodeURIComponent(conversacion.id)}/messages`, {
    consulta: { accountId: conversacion.accountId, limit: 50, sortOrder: 'desc' },
    esperarLimite: true,
  })
  if (r.estado !== 200 || !Array.isArray(r.cuerpo?.messages)) throw new Error(motivoDeError(r))

  const base = {
    negocio,
    cuenta: conversacion.accountId,
    plataforma: conversacion.platform,
    cuenta_nombre: conversacion.accountUsername ?? null,
    conversacion: conversacion.id,
    participante_id: conversacion.participantId ?? null,
    participante_nombre: conversacion.participantName ?? null,
  }

  let nuevos = 0
  // Del más antiguo al más nuevo
  for (const m of [...r.cuerpo.messages].reverse()) {
    if (!m?.id) continue
    const fecha = m.createdAt ?? m.sentAt ?? null
    const datos = { ...base, mensaje_id: m.id, texto: m.message ?? null, adjuntos: adjuntosDeZernio(m.attachments), fecha }

    let resultado
    if (m.direction === 'incoming') {
      resultado = await llamar(admin, 'zernio_mensaje_entrante', {
        p: {
          ...datos,
          participante_id: m.senderId ?? base.participante_id,
          participante_nombre: m.senderName ?? base.participante_nombre,
          // Lo antiguo entra como historial: sin avisos ni contador de no leídos
          silencioso: fecha ? Date.now() - new Date(fecha).getTime() > HISTORIAL_MS : false,
        },
      })
    } else {
      const error = m.deliveryError
      resultado = await llamar(admin, 'zernio_mensaje_saliente', {
        p: {
          ...datos,
          estado: estadoDeEntrega(m.deliveryStatus),
          error: typeof error === 'string' ? error : error ? String(error.message ?? error.title ?? JSON.stringify(error)) : null,
        },
      })
    }
    if (resultado?.nuevo) nuevos++
  }
  return nuevos
}
