import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Outlet } from 'react-router'
import { config } from '../config'
import { useAuth } from './auth'
import { leerAjustesIA, leerConversacion, listarAgentes, listarConversaciones, listarEtiquetas } from './crm'
import { useNegocio } from './negocio'
import { supabase } from './supabase'
import type { Agente, Conversacion, Etiqueta } from './tipos'

/**
 * Estado de la bandeja, compartido por toda la app mientras hay sesión:
 *  - la lista de conversaciones que la persona puede ver, actualizada en vivo
 *    (Supabase Realtime) sin recargar;
 *  - las personas del equipo (para mostrar y elegir el agente asignado);
 *  - el contador de no leídos en el título de la pestaña y el sonido opcional.
 *
 * Uso:  const { conversaciones, agentes, sinLeer } = useBandeja()
 */

type EstadoBandeja = {
  conversaciones: Conversacion[]
  cargando: boolean
  error: string
  /** Vuelve a leer la lista (por si se perdió algún cambio en vivo). */
  recargar: () => Promise<void>
  /** Actualiza una conversación en la lista sin esperar al aviso en vivo. */
  actualizar: (id: number) => Promise<Conversacion | null>
  agentes: Agente[]
  /** Etiquetas del negocio para marcar conversaciones. */
  etiquetas: Etiqueta[]
  /** Vuelve a leer las etiquetas (después de crear o borrar una). */
  recargarEtiquetas: () => void
  /** ¿El negocio tiene encendida la IA que responde sola a los clientes? */
  iaActiva: boolean
  /** Nombre de una persona del equipo por su id. */
  nombreAgente: (id: string | null) => string
  /** Mensajes sin leer en mis conversaciones y en las que están sin asignar. */
  sinLeer: number
  sonido: boolean
  cambiarSonido: (activo: boolean) => void
}

const Contexto = createContext<EstadoBandeja | null>(null)

export function useBandeja() {
  const contexto = useContext(Contexto)
  if (!contexto) throw new Error('useBandeja() debe usarse dentro de <ProveedorBandeja>.')
  return contexto
}

const CLAVE_SONIDO = 'bandeja-sonido'

/** Sonido corto de aviso (sin archivos: se genera en el navegador). */
function sonar() {
  try {
    const Audio = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Audio) return
    const audio = new Audio()
    const oscilador = audio.createOscillator()
    const volumen = audio.createGain()
    oscilador.type = 'sine'
    oscilador.frequency.setValueAtTime(880, audio.currentTime)
    oscilador.frequency.setValueAtTime(1175, audio.currentTime + 0.12)
    volumen.gain.setValueAtTime(0.0001, audio.currentTime)
    volumen.gain.exponentialRampToValueAtTime(0.18, audio.currentTime + 0.02)
    volumen.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.35)
    oscilador.connect(volumen).connect(audio.destination)
    oscilador.start()
    oscilador.stop(audio.currentTime + 0.36)
    oscilador.onended = () => audio.close()
  } catch {
    /* si el navegador no deja sonar, no pasa nada */
  }
}

/** Ordena como la bandeja: lo más reciente arriba. */
const ordenar = (lista: Conversacion[]) =>
  [...lista].sort((a, b) => (b.ultimo_mensaje_en ?? b.creado_en).localeCompare(a.ultimo_mensaje_en ?? a.creado_en))

/** Va en App.tsx, dentro de <RutaNegocio>: envuelve todas las pantallas con sesión. */
export function ProveedorBandeja({ children }: { children?: ReactNode }) {
  const { usuario } = useAuth()
  const { negocio, puede } = useNegocio()
  const usaBandeja = puede('conversaciones.ver')
  const [conversaciones, setConversaciones] = useState<Conversacion[]>([])
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState('')
  const [agentes, setAgentes] = useState<Agente[]>([])
  const [etiquetas, setEtiquetas] = useState<Etiqueta[]>([])
  const [iaActiva, setIaActiva] = useState(false)
  const [sonido, setSonido] = useState(() => localStorage.getItem(CLAVE_SONIDO) === 'si')
  const sonidoRef = useRef(sonido)
  sonidoRef.current = sonido
  // Última lista conocida: sirve para saber si a una conversación le llegó un mensaje nuevo
  const listaRef = useRef(conversaciones)
  listaRef.current = conversaciones

  const recargar = useCallback(async () => {
    if (!usaBandeja) {
      setCargando(false)
      return
    }
    try {
      setConversaciones(ordenar(await listarConversaciones(negocio.id)))
      setError('')
      // De paso se revisa si la IA sigue encendida (el Dueño la puede cambiar en cualquier momento)
      leerAjustesIA(negocio.id).then((a) => setIaActiva(a.activa)).catch(() => undefined)
    } catch {
      setError('No se pudieron cargar las conversaciones. Revisa tu conexión.')
    } finally {
      setCargando(false)
    }
  }, [negocio.id, usaBandeja])

  const recargarEtiquetas = useCallback(() => {
    if (!usaBandeja) return
    listarEtiquetas(negocio.id).then(setEtiquetas).catch(() => setEtiquetas([]))
  }, [negocio.id, usaBandeja])

  /** Lee una conversación y la pone al día en la lista (o la quita si ya no se puede ver). */
  const actualizar = useCallback(async (id: number) => {
    const fila = await leerConversacion(id).catch(() => undefined)
    if (fila === undefined) return null
    setConversaciones((lista) => {
      const resto = lista.filter((c) => c.id !== id)
      return fila ? ordenar([fila, ...resto]) : resto
    })
    return fila
  }, [])

  useEffect(() => {
    setCargando(true)
    setConversaciones([])
    recargar()
    if (!usaBandeja) return

    listarAgentes(negocio.id).then(setAgentes).catch(() => setAgentes([]))
    recargarEtiquetas()

    // Cambios en vivo: cada persona recibe solo las conversaciones que puede ver (RLS)
    const canal = supabase
      .channel(`conversaciones:${negocio.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'conversaciones', filter: `negocio_id=eq.${negocio.id}` },
        async (cambio) => {
          const nueva = cambio.new as Partial<Conversacion> | null
          const anterior = cambio.old as Partial<Conversacion> | null
          const id = nueva?.id ?? anterior?.id
          if (!id) return
          if (cambio.eventType === 'DELETE') {
            setConversaciones((lista) => lista.filter((c) => c.id !== id))
            return
          }
          const antes = listaRef.current.find((c) => c.id === id)?.no_leidos ?? 0
          const fila = await actualizar(id)
          // Sonido: llegó un mensaje nuevo del cliente a una conversación mía o sin asignar
          const subio = (fila?.no_leidos ?? 0) > antes
          if (sonidoRef.current && fila && subio && (fila.agente_id === null || fila.agente_id === usuario?.id)) sonar()
        },
      )
      .subscribe()

    // Red de seguridad: cada minuto, y al volver a la pestaña o recuperar la conexión,
    // se vuelve a leer la lista (por ejemplo, si reasignaron una conversación a otra persona)
    const cada = window.setInterval(recargar, 60_000)
    const alVolver = () => document.visibilityState === 'visible' && recargar()
    document.addEventListener('visibilitychange', alVolver)
    window.addEventListener('online', recargar)

    return () => {
      supabase.removeChannel(canal)
      window.clearInterval(cada)
      document.removeEventListener('visibilitychange', alVolver)
      window.removeEventListener('online', recargar)
    }
  }, [negocio.id, usaBandeja, recargar, actualizar, recargarEtiquetas, usuario?.id])

  const sinLeer = useMemo(
    () =>
      conversaciones
        .filter((c) => c.estado === 'abierta' && (c.agente_id === null || c.agente_id === usuario?.id))
        .reduce((total, c) => total + c.no_leidos, 0),
    [conversaciones, usuario?.id],
  )

  // Contador en el título de la pestaña del navegador: "(3) Nombre del negocio"
  useEffect(() => {
    document.title = sinLeer > 0 ? `(${sinLeer > 99 ? '99+' : sinLeer}) ${config.negocio.nombre}` : config.negocio.nombre
    return () => {
      document.title = config.negocio.nombre
    }
  }, [sinLeer])

  const valor = useMemo<EstadoBandeja>(
    () => ({
      conversaciones,
      cargando,
      error,
      recargar,
      actualizar,
      agentes,
      etiquetas,
      recargarEtiquetas,
      iaActiva,
      nombreAgente: (id) => (id ? agentes.find((a) => a.usuario_id === id)?.nombre ?? 'Alguien del equipo' : config.textos.bandeja.sinAsignar),
      sinLeer,
      sonido,
      cambiarSonido: (activo) => {
        localStorage.setItem(CLAVE_SONIDO, activo ? 'si' : 'no')
        setSonido(activo)
        if (activo) sonar() // así se escucha cómo suena (y el navegador lo deja sonar después)
      },
    }),
    [conversaciones, cargando, error, recargar, actualizar, agentes, etiquetas, recargarEtiquetas, iaActiva, sinLeer, sonido],
  )

  return <Contexto.Provider value={valor}>{children ?? <Outlet />}</Contexto.Provider>
}
