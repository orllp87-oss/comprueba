import { FunctionsHttpError } from '@supabase/supabase-js'
import { config } from '../config'
import { supabase } from './supabase'

/**
 * Conexión con la IA.
 *
 * IMPORTANTE: el navegador NUNCA habla directo con OpenAI o Anthropic.
 * Llama a la función del servidor `asistente-ia`
 * (supabase/functions/asistente-ia), que es la única que conoce la llave
 * secreta de la IA y además verifica que el usuario haya iniciado sesión.
 */

export type MensajeChat = {
  rol: 'usuario' | 'asistente'
  texto: string
}

export async function preguntarIA(mensajes: MensajeChat[]): Promise<string> {
  const { data, error } = await supabase.functions.invoke<{ respuesta: string }>(
    'asistente-ia',
    {
      body: {
        mensajes,
        instrucciones: config.ia.instrucciones,
      },
    },
  )

  if (error) {
    // Si la función respondió con un error, mostramos su mensaje.
    if (error instanceof FunctionsHttpError) {
      const respuesta: Response = error.context
      if (respuesta.status === 401) {
        throw new Error('Tu sesión expiró. Cierra sesión y vuelve a entrar.')
      }
      const cuerpo = await respuesta.json().catch(() => null)
      throw new Error(
        typeof cuerpo?.error === 'string' ? cuerpo.error : 'La IA no pudo responder.',
      )
    }
    throw new Error(
      'No se pudo conectar con la función de IA. ¿Ya la publicaste en Supabase?',
    )
  }

  return data?.respuesta ?? ''
}
