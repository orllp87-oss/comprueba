/**
 * ============================================================
 *  Función del servidor: asistente-ia
 * ============================================================
 *  Recibe la conversación del chat y responde usando la IA.
 *
 *  ¿Por qué en el servidor? Porque la llave de la IA
 *  (ANTHROPIC_API_KEY u OPENAI_API_KEY) es secreta: si estuviera en el
 *  navegador, cualquiera podría copiarla y gastar tu saldo.
 *  Aquí la llave vive en los "secrets" de Supabase y nunca sale.
 *
 *  Seguridad incluida:
 *   - Solo usuarios con sesión iniciada pueden llamarla (auth: 'user').
 *   - Se limita la cantidad y el largo de los mensajes (controla el gasto).
 *
 *  Llaves (configúralas en Supabase, NO en el código):
 *    npx supabase secrets set ANTHROPIC_API_KEY=sk-ant-...
 *    npx supabase secrets set OPENAI_API_KEY=sk-...
 *  Con una sola basta. Si pones las dos, se usa Anthropic
 *  (o la que indiques en IA_PROVEEDOR: "anthropic" u "openai").
 * ============================================================
 */
import '@supabase/functions-js/edge-runtime.d.ts'
import Anthropic from '@anthropic-ai/sdk'
import { withSupabase } from '@supabase/server'
import OpenAI from 'openai'

// ---------------------------------------------------------------
// Ajustes (puedes cambiarlos)
// ---------------------------------------------------------------

/** Modelo de Anthropic (Claude). */
const MODELO_ANTHROPIC = 'claude-opus-5-5'

/** Modelo de OpenAI. Se puede cambiar sin tocar el código con el secret OPENAI_MODELO. */
const MODELO_OPENAI = Deno.env.get('OPENAI_MODELO') || 'gpt-5.5'

/** Máximo de mensajes de la conversación que se envían a la IA. */
const MAX_MENSAJES = 20

/** Máximo de caracteres por mensaje. */
const MAX_CARACTERES = 4000

/** Instrucciones por defecto si la app no envía las suyas (src/config.ts -> ia.instrucciones). */
const INSTRUCCIONES_POR_DEFECTO =
  'Eres un asistente virtual amable. Responde en español, de forma clara y breve.'

// ---------------------------------------------------------------

type Mensaje = { rol: 'usuario' | 'asistente'; texto: string }

export default {
  // withSupabase revisa que quien llama tenga una sesión válida
  // y responde solo a las peticiones del navegador (CORS).
  fetch: withSupabase({ auth: 'user' }, async (req) => {
    if (req.method !== 'POST') {
      return Response.json({ error: 'Usa el método POST.' }, { status: 405 })
    }

    // 1) Leer y validar lo que envió la app
    const cuerpo = await req.json().catch(() => null)
    const mensajes = validarMensajes(cuerpo?.mensajes)
    if (!mensajes) {
      return Response.json(
        { error: `Envía entre 1 y ${MAX_MENSAJES} mensajes de máximo ${MAX_CARACTERES} caracteres.` },
        { status: 400 },
      )
    }
    const instrucciones =
      typeof cuerpo?.instrucciones === 'string' && cuerpo.instrucciones.trim()
        ? cuerpo.instrucciones.slice(0, MAX_CARACTERES)
        : INSTRUCCIONES_POR_DEFECTO

    // 2) Elegir la IA según las llaves configuradas
    const llaveAnthropic = Deno.env.get('ANTHROPIC_API_KEY')
    const llaveOpenAI = Deno.env.get('OPENAI_API_KEY')
    const preferida = Deno.env.get('IA_PROVEEDOR')?.toLowerCase()
    const usarOpenAI = llaveOpenAI && (!llaveAnthropic || preferida === 'openai')

    if (!llaveAnthropic && !llaveOpenAI) {
      return Response.json(
        { error: 'Falta configurar la llave de la IA en Supabase (ANTHROPIC_API_KEY u OPENAI_API_KEY).' },
        { status: 500 },
      )
    }

    // 3) Preguntar a la IA
    try {
      const respuesta = usarOpenAI
        ? await preguntarOpenAI(llaveOpenAI!, instrucciones, mensajes)
        : await preguntarAnthropic(llaveAnthropic!, instrucciones, mensajes)
      return Response.json({ respuesta })
    } catch (error) {
      // El detalle técnico queda en los logs de Supabase (Edge Functions -> Logs)
      console.error('Error al llamar a la IA:', error)
      return Response.json({ error: mensajeDeError(error) }, { status: 502 })
    }
  }),
}

// ---------------------------------------------------------------
// Anthropic (Claude)
// ---------------------------------------------------------------
async function preguntarAnthropic(llave: string, instrucciones: string, mensajes: Mensaje[]) {
  const cliente = new Anthropic({ apiKey: llave })

  const respuesta = await cliente.beta.messages.create({
    model: MODELO_ANTHROPIC,
    max_tokens: 16000,
    // Esfuerzo bajo: respuestas rápidas y económicas, ideal para un chat.
    // Súbelo a 'medium' o 'high' si necesitas respuestas más elaboradas.
    output_config: { effort: 'low' },
    // Si el modelo rechaza una pregunta por seguridad, Anthropic reintenta
    // automáticamente con otro modelo. (Si cambias a un modelo Haiku,
    // borra estas dos líneas: no lo admite.)
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: instrucciones,
    messages: mensajes.map((m) => ({
      role: m.rol === 'usuario' ? ('user' as const) : ('assistant' as const),
      content: m.texto,
    })),
  })

  if (respuesta.stop_reason === 'refusal') {
    return 'Lo siento, no puedo ayudarte con esa solicitud.'
  }

  // La respuesta puede venir en varios bloques: unimos solo los de texto
  return respuesta.content
    .map((bloque) => (bloque.type === 'text' ? bloque.text : ''))
    .join('')
    .trim()
}

// ---------------------------------------------------------------
// OpenAI
// ---------------------------------------------------------------
async function preguntarOpenAI(llave: string, instrucciones: string, mensajes: Mensaje[]) {
  const cliente = new OpenAI({ apiKey: llave })

  const respuesta = await cliente.chat.completions.create({
    model: MODELO_OPENAI,
    messages: [
      { role: 'system', content: instrucciones },
      ...mensajes.map((m) => ({
        role: m.rol === 'usuario' ? ('user' as const) : ('assistant' as const),
        content: m.texto,
      })),
    ],
  })

  return respuesta.choices[0]?.message?.content?.trim() ?? ''
}

// ---------------------------------------------------------------
// Errores
// ---------------------------------------------------------------

/** Traduce los errores de la IA a un mensaje claro para el usuario. */
function mensajeDeError(error: unknown) {
  if (error instanceof Anthropic.AuthenticationError || error instanceof OpenAI.AuthenticationError) {
    return 'La llave de la IA no es válida. Revísala en los secrets de Supabase.'
  }
  if (error instanceof Anthropic.RateLimitError || error instanceof OpenAI.RateLimitError) {
    return 'La IA recibió demasiadas preguntas seguidas o la cuenta no tiene saldo. Espera un momento.'
  }
  return 'La IA no pudo responder en este momento. Inténtalo de nuevo.'
}

// ---------------------------------------------------------------
// Validación
// ---------------------------------------------------------------

/**
 * Revisa que los mensajes tengan el formato correcto.
 * Devuelve `null` si algo está mal.
 */
function validarMensajes(valor: unknown): Mensaje[] | null {
  if (!Array.isArray(valor) || valor.length === 0 || valor.length > MAX_MENSAJES) return null

  const mensajes: Mensaje[] = []
  for (const m of valor) {
    const valido =
      m &&
      (m.rol === 'usuario' || m.rol === 'asistente') &&
      typeof m.texto === 'string' &&
      m.texto.trim().length > 0 &&
      m.texto.length <= MAX_CARACTERES
    if (!valido) return null
    mensajes.push({ rol: m.rol, texto: m.texto })
  }

  // La conversación debe empezar y terminar con un mensaje del usuario
  while (mensajes.length && mensajes[0].rol !== 'usuario') mensajes.shift()
  if (!mensajes.length || mensajes[mensajes.length - 1].rol !== 'usuario') return null

  return mensajes
}
