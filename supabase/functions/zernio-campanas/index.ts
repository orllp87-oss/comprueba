/**
 * ============================================================
 *  Función del servidor: zernio-campanas (plantillas de WhatsApp y campañas)
 * ============================================================
 *  Acciones (POST con { accion, ... }):
 *    plantillas  { negocio_id }  -> trae de Zernio las plantillas aprobadas por Meta
 *                                   de cada número de WhatsApp del negocio
 *    enviar      { campana_id }  -> envía una campaña en borrador (una sola vez)
 *    actualizar  { campana_id }  -> consulta en Zernio cómo va la campaña
 *
 *  Rutas de Zernio (https://docs.zernio.com):
 *    GET  /v1/whatsapp/templates?accountId=        -> { templates: [{ name, language, status, category, components }] }
 *    POST /v1/broadcasts                           -> { broadcast: { id, status: "draft" } }
 *    POST /v1/broadcasts/{id}/recipients { phones } -> { added, skipped }
 *    POST /v1/broadcasts/{id}/send                 -> { status: sending|completed|failed, sent, failed, recipientCount }
 *    GET  /v1/broadcasts/{id}                      -> { broadcast: { status, sentCount, deliveredCount, readCount, failedCount } }
 *
 *  Una campaña NUNCA se envía dos veces: la base de datos la pasa de "borrador"
 *  a "enviando" una sola vez. Si Zernio falla a medias, se consulta el estado del
 *  envío antes de darlo por fallido, y no se reintenta sola: se crea otra campaña.
 * ============================================================
 */
import '@supabase/functions-js/edge-runtime.d.ts'
import { withSupabase } from '@supabase/server'
import { asegurarPerfil, llamar, motivoDeError, zernio, ZERNIO_LLAVE, type Admin, type Respuesta } from '../_compartido/zernio.ts'

// deno-lint-ignore no-explicit-any
type Json = any

const FALTA_LLAVE = 'Falta configurar la llave de Zernio (ZERNIO_API_KEY). Revisa la pantalla Canales.'

export default {
  fetch: withSupabase({ auth: 'user' }, async (req, ctx) => {
    if (req.method !== 'POST') {
      return Response.json({ error: 'Usa el método POST.' }, { status: 405 })
    }
    const cuerpo = await req.json().catch(() => null)
    const admin = ctx.supabaseAdmin as unknown as Admin

    try {
      // ---------- Traer las plantillas ----------
      if (cuerpo?.accion === 'plantillas') {
        // canales_para_plantillas() corta si la persona no tiene el permiso canales.ver
        const canales = await ctx.supabase.rpc('canales_para_plantillas', { p_negocio: cuerpo.negocio_id })
        if (canales.error) return errorSql(canales.error)
        const lista = (canales.data ?? []) as { id: number; zernio_account_id: string; nombre: string }[]
        if (lista.length === 0) return Response.json({ ok: true, canales: 0, plantillas: 0 })
        if (!ZERNIO_LLAVE) return Response.json({ error: FALTA_LLAVE }, { status: 400 })

        let total = 0
        for (const canal of lista) {
          const r = await zernio('GET', '/whatsapp/templates', { consulta: { accountId: canal.zernio_account_id }, esperarLimite: true })
          if (r.estado !== 200 || !Array.isArray(r.cuerpo?.templates)) {
            return Response.json({ error: `No se pudieron leer las plantillas de ${canal.nombre}: ${motivoDeError(r)}` }, { status: 502 })
          }
          total += await llamar(admin, 'zernio_guardar_plantillas', { p_canal: canal.id, p_plantillas: r.cuerpo.templates.map(plantillaDeZernio) })
        }
        return Response.json({ ok: true, canales: lista.length, plantillas: total })
      }

      // ---------- Enviar una campaña ----------
      if (cuerpo?.accion === 'enviar') {
        const id = Number(cuerpo.campana_id)
        // Valida el permiso y la pasa de "borrador" a "enviando": un segundo clic ya no entra aquí
        const preparada = await ctx.supabase.rpc('campana_para_enviar', { p_campana: id })
        if (preparada.error) return errorSql(preparada.error)
        const datos = preparada.data as Json
        if (datos.es_demo) return Response.json({ ok: true, campana: datos.campana })

        const guardar = (resultado: Record<string, unknown>) => llamar(admin, 'zernio_campana_resultado', { p_campana: id, p_datos: resultado })
        if (!ZERNIO_LLAVE) {
          return Response.json({ ok: true, campana: await guardar({ estado: 'fallo', error: FALTA_LLAVE }) })
        }

        const campana = datos.campana
        const perfil = await asegurarPerfil(admin, campana.negocio_id)
        const variables: string[] = campana.variables ?? []

        // 1) Crear el envío en borrador. Las variables son las mismas para todos (campo "custom").
        const creado = await zernio('POST', '/broadcasts', {
          cuerpo: {
            profileId: perfil,
            accountId: datos.zernio_account_id,
            platform: 'whatsapp',
            name: campana.nombre,
            template: {
              name: campana.plantilla_nombre,
              language: campana.plantilla_idioma,
              ...(variables.length
                ? {
                    components: [{ type: 'body', parameters: variables.map((_, i) => ({ type: 'text', text: `{{${i + 1}}}` })) }],
                    variableMapping: Object.fromEntries(variables.map((valor, i) => [String(i + 1), { field: 'custom', customValue: valor }])),
                  }
                : {}),
            },
          },
          cabeceras: { 'Idempotency-Key': `campana-${id}` },
          esperarLimite: true,
        })
        const broadcast = typeof creado.cuerpo?.broadcast?.id === 'string' ? creado.cuerpo.broadcast.id : null
        if (!broadcast) {
          return Response.json({ ok: true, campana: await guardar({ estado: 'fallo', error: motivoDeError(creado) }) })
        }
        await guardar({ broadcast })

        // 2) Destinatarios (teléfonos con código de país)
        const agregados = await zernio('POST', `/broadcasts/${encodeURIComponent(broadcast)}/recipients`, {
          cuerpo: { phones: datos.telefonos },
          esperarLimite: true,
        })
        if (agregados.estado < 200 || agregados.estado >= 300) {
          return Response.json({ ok: true, campana: await guardar({ estado: 'fallo', error: motivoDeError(agregados) }) })
        }

        // 3) Enviar. Si no hay respuesta clara, se consulta antes de darla por fallida.
        const envio = await zernio('POST', `/broadcasts/${encodeURIComponent(broadcast)}/send`, { esperarLimite: true })
        if (envio.estado >= 200 && envio.estado < 300) {
          return Response.json({ ok: true, campana: await guardar(totalesDe(envio.cuerpo?.status, envio.cuerpo, true)) })
        }
        const actual = await consultar(broadcast)
        if (actual && actual.status !== 'draft') {
          return Response.json({ ok: true, campana: await guardar(totalesDe(actual.status, actual, false)) })
        }
        const dudoso = envio.estado === 0 || envio.estado >= 500
        return Response.json({
          ok: true,
          campana: await guardar({
            estado: 'fallo',
            error: dudoso && !actual
              ? 'Zernio tuvo un error y no pudimos comprobar si la campaña salió. Pulsa "Actualizar" en unos minutos antes de crear otra.'
              : motivoDeError(envio),
          }),
        })
      }

      // ---------- Cómo va una campaña ----------
      if (cuerpo?.accion === 'actualizar') {
        const id = Number(cuerpo.campana_id)
        const datos = await ctx.supabase.rpc('campana_para_actualizar', { p_campana: id })
        if (datos.error) return errorSql(datos.error)
        const broadcast = (datos.data as Json)?.zernio_broadcast_id
        if (!broadcast || !ZERNIO_LLAVE) return Response.json({ ok: true })
        const actual = await consultar(broadcast)
        if (!actual) return Response.json({ error: 'No se pudo consultar la campaña en Zernio. Inténtalo de nuevo.' }, { status: 502 })
        // Un borrador en Zernio significa que el envío no llegó a empezar: no se cambia el estado
        const campana = await llamar(admin, 'zernio_campana_resultado', {
          p_campana: id,
          p_datos: actual.status === 'draft' ? {} : totalesDe(actual.status, actual, false),
        })
        return Response.json({ ok: true, campana })
      }

      return Response.json({ error: 'Acción no reconocida.' }, { status: 400 })
    } catch (error) {
      console.error('zernio-campanas:', (error as Error).message)
      return Response.json({ error: 'No se pudo completar la acción. Inténtalo de nuevo.' }, { status: 500 })
    }
  }),
}

/** GET /v1/broadcasts/{id} -> el envío, o null si no se pudo consultar. */
async function consultar(broadcast: string): Promise<Json | null> {
  const r: Respuesta = await zernio('GET', `/broadcasts/${encodeURIComponent(broadcast)}`, { esperarLimite: true, esperaMaxima: 20 })
  return r.estado === 200 && r.cuerpo?.broadcast ? r.cuerpo.broadcast : null
}

/** Estado y totales de Zernio -> columnas de la tabla campanas. */
function totalesDe(estadoZernio: unknown, datos: Json, delEnvio: boolean) {
  const estados: Record<string, string> = { sending: 'enviando', scheduled: 'enviando', completed: 'enviada', failed: 'fallo', cancelled: 'cancelada' }
  const numero = (valor: unknown) => (typeof valor === 'number' && Number.isFinite(valor) ? Math.round(valor) : undefined)
  return {
    estado: estados[String(estadoZernio)] ?? 'enviando',
    // La respuesta de /send trae sent y failed; la de GET trae los contadores completos
    enviados: delEnvio ? numero(datos?.sent) : numero(datos?.sentCount),
    entregados: delEnvio ? undefined : numero(datos?.deliveredCount),
    leidos: delEnvio ? undefined : numero(datos?.readCount),
    fallidos: delEnvio ? numero(datos?.failed) : numero(datos?.failedCount),
    error: estadoZernio === 'failed' ? 'Zernio no pudo enviar la campaña. Revisa el saldo y el número en tu panel de Zernio.' : '',
  }
}

/**
 * Plantilla de Zernio -> fila de plantillas_whatsapp.
 * Esta app envía plantillas con variables numeradas en el cuerpo ({{1}}, {{2}}...).
 * Las que piden algo más al enviar (encabezado con imagen o con variables, botones
 * con variables, variables con nombre) se guardan como "no compatibles".
 */
function plantillaDeZernio(t: Json) {
  const componentes: Json[] = Array.isArray(t?.components) ? t.components : []
  const tipo = (c: Json) => String(c?.type ?? '').toUpperCase()
  const cuerpo = String(componentes.find((c) => tipo(c) === 'BODY')?.text ?? '')
  const encabezado = componentes.find((c) => tipo(c) === 'HEADER')
  const botones: Json[] = componentes.find((c) => tipo(c) === 'BUTTONS')?.buttons ?? []

  const marcas = [...cuerpo.matchAll(/\{\{\s*([^}]+?)\s*\}\}/g)].map((m) => m[1])
  const numeradas = marcas.every((m) => /^\d+$/.test(m))
  const variables = numeradas ? new Set(marcas).size : 0
  // Deben ir seguidas: {{1}}, {{2}}... sin saltos
  const seguidas = numeradas && [...new Set(marcas)].every((m) => Number(m) >= 1 && Number(m) <= variables)

  const encabezadoSimple = !encabezado || (String(encabezado.format ?? 'TEXT').toUpperCase() === 'TEXT' && !/\{\{/.test(String(encabezado.text ?? '')))
  const botonesSimples = botones.every((b) => !/\{\{/.test(JSON.stringify(b ?? {})))

  return {
    nombre: String(t?.name ?? ''),
    idioma: String(t?.language ?? ''),
    categoria: typeof t?.category === 'string' ? t.category : null,
    estado: typeof t?.status === 'string' ? t.status : 'PENDING',
    cuerpo,
    variables,
    compatible: Boolean(cuerpo) && seguidas && encabezadoSimple && botonesSimples && tipo({ type: t?.parameter_format }) !== 'NAMED',
  }
}

/** Convierte un error de la base de datos en una respuesta para la app. */
function errorSql(error: { code?: string; message: string }) {
  const propio = error.code === 'P0001' || error.code === '42501'
  return Response.json(
    { error: propio ? error.message : 'No se pudo completar la acción. Inténtalo de nuevo.' },
    { status: error.code === '42501' ? 403 : 400 },
  )
}
