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

/** Modelo de OpenAI que convierte los audios a texto. Se puede cambiar con el secret OPENAI_MODELO_AUDIO. */
const MODELO_AUDIO = Deno.env.get('OPENAI_MODELO_AUDIO') || 'whisper-1'

/** Una foto del cliente lista para enviarla a la IA. */
export type ImagenIA = { mime: string; base64: string }

export const FALTA_LLAVE_IA = 'Falta configurar la llave de la IA en Supabase (ANTHROPIC_API_KEY u OPENAI_API_KEY).'

/** ¿Hay alguna llave de IA configurada? */
export function hayLlaveIA() {
  return Boolean(Deno.env.get('ANTHROPIC_API_KEY') || Deno.env.get('OPENAI_API_KEY'))
}

/** Qué IA se usará con las llaves guardadas: 'anthropic', 'openai' o null si no hay ninguna. */
export function proveedorIA(): 'anthropic' | 'openai' | null {
  const llaveAnthropic = Deno.env.get('ANTHROPIC_API_KEY')
  const llaveOpenAI = Deno.env.get('OPENAI_API_KEY')
  if (!llaveAnthropic && !llaveOpenAI) return null
  return llaveOpenAI && (!llaveAnthropic || Deno.env.get('IA_PROVEEDOR')?.toLowerCase() === 'openai') ? 'openai' : 'anthropic'
}

/**
 * Pregunta a la IA configurada y devuelve el texto de la respuesta
 * ('' si no respondió). Lanza un error si la llamada falla.
 */
export async function preguntarIA(instrucciones: string, pedido: string, imagenes: ImagenIA[] = []): Promise<string> {
  const llaveAnthropic = Deno.env.get('ANTHROPIC_API_KEY')
  const llaveOpenAI = Deno.env.get('OPENAI_API_KEY')
  const preferida = Deno.env.get('IA_PROVEEDOR')?.toLowerCase()
  const usarOpenAI = llaveOpenAI && (!llaveAnthropic || preferida === 'openai')
  if (!llaveAnthropic && !llaveOpenAI) throw new Error(FALTA_LLAVE_IA)
  return usarOpenAI
    ? await preguntarOpenAI(llaveOpenAI!, instrucciones, pedido, imagenes)
    : await preguntarAnthropic(llaveAnthropic!, instrucciones, pedido, imagenes)
}

/** ¿Se pueden transcribir audios? (necesita la llave de OpenAI: Anthropic no recibe audio) */
export function puedeTranscribir() {
  return Boolean(Deno.env.get('OPENAI_API_KEY'))
}

/** Extensión de archivo que OpenAI reconoce para cada tipo de audio. */
const EXTENSION_DE_AUDIO: Record<string, string> = {
  'audio/ogg': 'ogg', 'audio/opus': 'ogg', 'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/mp4': 'm4a', 'audio/m4a': 'm4a',
  'audio/x-m4a': 'm4a', 'audio/aac': 'm4a', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/webm': 'webm', 'video/mp4': 'mp4',
}

/**
 * Convierte un audio a texto con OpenAI. Devuelve null si no hay llave de
 * OpenAI o si el formato no se puede transcribir. Lanza un error si la llamada falla.
 */
export async function transcribirAudio(bytes: Uint8Array, mime: string): Promise<string | null> {
  const llave = Deno.env.get('OPENAI_API_KEY')
  const extension = EXTENSION_DE_AUDIO[mime.split(';')[0].trim().toLowerCase()]
  if (!llave || !extension) return null
  const cliente = new OpenAI({ apiKey: llave })
  const resultado = await cliente.audio.transcriptions.create({
    file: new File([bytes], `audio.${extension}`, { type: mime }),
    model: MODELO_AUDIO,
  })
  return resultado.text?.trim() || null
}

// ---------------------------------------------------------------
// Anthropic (Claude)
// ---------------------------------------------------------------
async function preguntarAnthropic(llave: string, instrucciones: string, pedido: string, imagenes: ImagenIA[]) {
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
    messages: [
      {
        role: 'user',
        // Las fotos del cliente van antes del texto, como bloques de imagen en base64
        content: [
          ...imagenes.map((imagen) => ({
            type: 'image' as const,
            source: { type: 'base64' as const, media_type: imagen.mime as 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp', data: imagen.base64 },
          })),
          { type: 'text' as const, text: pedido },
        ],
      },
    ],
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
async function preguntarOpenAI(llave: string, instrucciones: string, pedido: string, imagenes: ImagenIA[]) {
  const cliente = new OpenAI({ apiKey: llave })

  const respuesta = await cliente.chat.completions.create({
    model: MODELO_OPENAI,
    messages: [
      { role: 'system', content: instrucciones },
      {
        role: 'user',
        content: [
          { type: 'text', text: pedido },
          ...imagenes.map((imagen) => ({ type: 'image_url' as const, image_url: { url: `data:${imagen.mime};base64,${imagen.base64}` } })),
        ],
      },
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
