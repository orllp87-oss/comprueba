/**
 * Lo común para hablar con la IA (Anthropic u OpenAI) desde las funciones del
 * servidor. Lo usan ia-conversacion (botones Sugerir y Resumir) y la IA que
 * responde sola a los clientes (responder-ia.ts).
 *
 * Las llaves viven en los secrets de Supabase, nunca en el navegador:
 *   npx supabase secrets set ANTHROPIC_API_KEY=sk-ant-...
 *   npx supabase secrets set OPENAI_API_KEY=sk-...
 */
import Anthropic from '@anthropic-ai/sdk'
import OpenAI from 'openai'

/** Modelo de Anthropic (Claude). */
const MODELO_ANTHROPIC = 'claude-opus-5-5'

/** Modelo de OpenAI. Se puede cambiar sin tocar el código con el secret OPENAI_MODELO. */
const MODELO_OPENAI = Deno.env.get('OPENAI_MODELO') || 'gpt-5.5'

export const FALTA_LLAVE_IA = 'Falta configurar la llave de la IA en Supabase (ANTHROPIC_API_KEY u OPENAI_API_KEY).'

export type FilaMensaje = { direccion: string; texto: string | null; adjuntos: { tipo?: string; emoji?: string }[] | null }

/** ¿Hay alguna llave de IA configurada? */
export function hayLlaveIA() {
  return Boolean(Deno.env.get('ANTHROPIC_API_KEY') || Deno.env.get('OPENAI_API_KEY'))
}

/** Qué IA se va a usar según las llaves guardadas (null si no hay ninguna). */
export function proveedorIA(): 'anthropic' | 'openai' | null {
  const hayAnthropic = Boolean(Deno.env.get('ANTHROPIC_API_KEY'))
  const hayOpenAI = Boolean(Deno.env.get('OPENAI_API_KEY'))
  if (!hayAnthropic && !hayOpenAI) return null
  const preferida = Deno.env.get('IA_PROVEEDOR')?.toLowerCase()
  return hayOpenAI && (!hayAnthropic || preferida === 'openai') ? 'openai' : 'anthropic'
}

/**
 * Pregunta a la IA configurada y devuelve el texto de la respuesta
 * ('' si no respondió). Lanza un error si la llamada falla.
 */
export async function preguntarIA(instrucciones: string, pedido: string): Promise<string> {
  const llaveAnthropic = Deno.env.get('ANTHROPIC_API_KEY')
  const llaveOpenAI = Deno.env.get('OPENAI_API_KEY')
  const preferida = Deno.env.get('IA_PROVEEDOR')?.toLowerCase()
  const usarOpenAI = llaveOpenAI && (!llaveAnthropic || preferida === 'openai')
  if (!llaveAnthropic && !llaveOpenAI) throw new Error(FALTA_LLAVE_IA)
  return usarOpenAI
    ? await preguntarOpenAI(llaveOpenAI!, instrucciones, pedido)
    : await preguntarAnthropic(llaveAnthropic!, instrucciones, pedido)
}

/** Texto de un mensaje para la IA (si no tiene texto, describe el adjunto). */
export function textoDe(m: FilaMensaje) {
  const texto = (m.texto ?? '').trim()
  if (texto) return texto.slice(0, 1500)
  const adjunto = m.adjuntos?.[0]
  if (!adjunto) return '[mensaje sin texto]'
  if (adjunto.tipo === 'reaction') return `[reaccionó con ${adjunto.emoji ?? 'un emoji'}]`
  const nombres: Record<string, string> = { image: 'una foto', video: 'un video', audio: 'un audio', file: 'un documento', sticker: 'un sticker' }
  return `[envió ${nombres[adjunto.tipo ?? ''] ?? 'un adjunto'}]`
}

// ---------------------------------------------------------------
// Anthropic (Claude)
// ---------------------------------------------------------------
async function preguntarAnthropic(llave: string, instrucciones: string, pedido: string) {
  const cliente = new Anthropic({ apiKey: llave })

  const respuesta = await cliente.beta.messages.create({
    model: MODELO_ANTHROPIC,
    max_tokens: 16000,
    // Esfuerzo bajo: respuestas rápidas y económicas, ideal para un chat.
    output_config: { effort: 'low' },
    // Si el modelo rechaza un pedido por seguridad, Anthropic reintenta
    // automáticamente con otro modelo. (Si cambias a un modelo Haiku,
    // borra estas dos líneas: no lo admite.)
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: instrucciones,
    messages: [{ role: 'user', content: pedido }],
  })

  if (respuesta.stop_reason === 'refusal') return ''

  // La respuesta puede venir en varios bloques: unimos solo los de texto
  return respuesta.content
    .map((bloque) => (bloque.type === 'text' ? bloque.text : ''))
    .join('')
    .trim()
}

// ---------------------------------------------------------------
// OpenAI
// ---------------------------------------------------------------
async function preguntarOpenAI(llave: string, instrucciones: string, pedido: string) {
  const cliente = new OpenAI({ apiKey: llave })

  const respuesta = await cliente.chat.completions.create({
    model: MODELO_OPENAI,
    messages: [
      { role: 'system', content: instrucciones },
      { role: 'user', content: pedido },
    ],
  })

  return respuesta.choices[0]?.message?.content?.trim() ?? ''
}

/** Traduce los errores de la IA a un mensaje claro para el usuario. */
export function mensajeDeError(error: unknown) {
  if (error instanceof Error && error.message === FALTA_LLAVE_IA) return FALTA_LLAVE_IA
  if (error instanceof Anthropic.AuthenticationError || error instanceof OpenAI.AuthenticationError) {
    return 'La llave de la IA no es válida. Revísala en los secrets de Supabase.'
  }
  if (error instanceof Anthropic.RateLimitError || error instanceof OpenAI.RateLimitError) {
    return 'La IA recibió demasiadas preguntas seguidas o la cuenta no tiene saldo. Espera un momento.'
  }
  return 'La IA no pudo responder en este momento. Inténtalo de nuevo.'
}
