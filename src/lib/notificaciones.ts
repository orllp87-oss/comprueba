import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuth } from './auth'
import { avisoConNombresDeRol, cargarNombresDeRoles } from './roles'
import { supabase } from './supabase'
import type { Notificacion } from './tipos'

/** Cuántas notificaciones se muestran en la campana. */
const MAXIMO = 30

/**
 * Notificaciones del usuario actual (tabla `notificaciones`).
 *
 * - Carga las últimas al abrir la app.
 * - Escucha en vivo (Supabase Realtime): cuando llega una nueva,
 *   aparece al instante y se llama a `alLlegar`.
 *
 * Las notificaciones se crean en la base de datos con privado.notificar()
 * (ver CLAUDE.md -> "Notificaciones").
 */
export function useNotificaciones(alLlegar?: (nueva: Notificacion) => void) {
  const { usuario } = useAuth()
  const [lista, setLista] = useState<Notificacion[]>([])

  // Guardamos la función en una referencia para no reconectar en cada render
  const alLlegarRef = useRef(alLlegar)
  useEffect(() => {
    alLlegarRef.current = alLlegar
  }, [alLlegar])

  useEffect(() => {
    if (!usuario) return
    let activo = true

    // Los avisos que arma la base de datos con el nombre de un rol lo muestran como en config.ts
    Promise.all([
      supabase.from('notificaciones').select('*').order('creado_en', { ascending: false }).limit(MAXIMO),
      cargarNombresDeRoles(),
    ]).then(([{ data }]) => {
      if (activo) setLista(((data ?? []) as Notificacion[]).map(avisoConNombresDeRol))
    })

    // Avisos en vivo: solo llegan las notificaciones de este usuario (RLS)
    const canal = supabase
      .channel(`notificaciones:${usuario.id}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'notificaciones', filter: `usuario_id=eq.${usuario.id}` },
        (cambio) => {
          const nueva = avisoConNombresDeRol(cambio.new as Notificacion)
          setLista((actual) => [nueva, ...actual.filter((n) => n.id !== nueva.id)].slice(0, MAXIMO))
          alLlegarRef.current?.(nueva)
        },
      )
      .subscribe()

    return () => {
      activo = false
      supabase.removeChannel(canal)
    }
  }, [usuario])

  const marcarLeida = useCallback(async (id: number) => {
    setLista((actual) => actual.map((n) => (n.id === id ? { ...n, leida: true } : n)))
    await supabase.from('notificaciones').update({ leida: true }).eq('id', id)
  }, [])

  const marcarTodas = useCallback(async () => {
    setLista((actual) => actual.map((n) => ({ ...n, leida: true })))
    await supabase.from('notificaciones').update({ leida: true }).eq('leida', false)
  }, [])

  return {
    notificaciones: lista,
    sinLeer: lista.filter((n) => !n.leida).length,
    marcarLeida,
    marcarTodas,
  }
}
