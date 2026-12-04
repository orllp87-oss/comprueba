import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { useAuth } from './auth'
import { conNombreDeRol } from './roles'
import { supabase } from './supabase'
import type { NegocioDelUsuario } from './tipos'

/**
 * Negocio activo y permisos del usuario.
 *
 * Una persona puede pertenecer a varios negocios (el suyo y otros que la
 * invitaron). Aquí se guarda cuál está usando ahora y qué puede hacer en él.
 *
 * Uso en cualquier pantalla con sesión:
 *   const { negocio, puede } = useNegocio()
 *   negocio.id     -> úsalo para filtrar consultas: .eq('negocio_id', negocio.id)
 *   puede('x.y')   -> true si su rol tiene ese permiso (mostrar u ocultar botones)
 *
 * Importante: `puede()` solo decide qué se MUESTRA. La seguridad real está
 * en las reglas RLS de la base de datos (supabase/migrations).
 */

export type EstadoNegocio = {
  /** Negocio que el usuario está usando ahora. */
  negocio: NegocioDelUsuario
  /** Todos los negocios a los que pertenece. */
  negocios: NegocioDelUsuario[]
  /** ¿Su rol tiene este permiso en el negocio activo? */
  puede: (permiso: string) => boolean
  /** Cambia el negocio activo. */
  cambiarNegocio: (negocioId: string) => void
  /** Vuelve a leer negocios, roles y permisos (ej: después de aceptar una invitación). */
  recargar: (elegir?: string) => Promise<void>
}

export const ContextoNegocio = createContext<EstadoNegocio | null>(null)

/** Devuelve el negocio activo y los permisos. Funciona dentro de <RutaNegocio>. */
export function useNegocio() {
  const contexto = useContext(ContextoNegocio)
  if (!contexto) throw new Error('useNegocio() debe usarse dentro de <RutaNegocio>.')
  return contexto
}

/** Clave para recordar el último negocio usado en este navegador. */
const claveGuardada = (usuarioId: string) => `negocio-activo:${usuarioId}`

/**
 * Carga los negocios del usuario (función mis_negocios de la base de datos)
 * y recuerda cuál está activo. La usa <RutaNegocio> (components/Rutas.tsx).
 */
export function useNegociosDelUsuario() {
  const { usuario } = useAuth()
  const [negocios, setNegocios] = useState<NegocioDelUsuario[] | null>(null)
  const [activoId, setActivoId] = useState<string | null>(null)
  const [error, setError] = useState('')

  const recargar = useCallback(
    async (elegir?: string) => {
      if (!usuario) return
      const { data, error } = await supabase.rpc('mis_negocios')
      if (error) {
        setError('No se pudieron cargar tus negocios. ¿Ya ejecutaste las migraciones?')
        return
      }
      // El nombre del rol que se muestra sale de config.ts (lib/roles.ts)
      const lista = ((data ?? []) as NegocioDelUsuario[]).map(conNombreDeRol)
      setError('')
      setNegocios(lista)
      // Elegimos: el pedido, el que ya estaba activo, el último usado o el primero
      setActivoId((actual) => {
        const guardado = localStorage.getItem(claveGuardada(usuario.id))
        const candidato = [elegir, actual, guardado].find((id) => id && lista.some((n) => n.id === id))
        return candidato ?? lista[0]?.id ?? null
      })
    },
    [usuario],
  )

  useEffect(() => {
    recargar()
  }, [recargar])

  // Recordamos el negocio activo para la próxima vez
  useEffect(() => {
    if (usuario && activoId) localStorage.setItem(claveGuardada(usuario.id), activoId)
  }, [usuario, activoId])

  return { negocios, activoId, error, recargar, cambiarNegocio: setActivoId }
}
