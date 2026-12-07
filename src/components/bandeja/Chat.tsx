import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent, type KeyboardEvent } from 'react'
import { Link } from 'react-router'
import { config } from '../../config'
import { useAuth } from '../../lib/auth'
import { useBandeja } from '../../lib/bandeja'
import {
  aplicarVariables, enviarMensaje, ErrorDeFuncion, listarMensajes, listarRespuestas, marcarLeida, MAXIMO_ADJUNTO, pausarIA, reabrirConversacion,
  reintentarMensaje, resumirConversacion, subirAdjunto, sugerirRespuesta, tipoDeArchivo, ventanaDeRespuesta,
} from '../../lib/crm'
import { formatearDia } from '../../lib/formato'
import { useNegocio } from '../../lib/negocio'
import { supabase } from '../../lib/supabase'
import type { Adjunto, Conversacion, Mensaje, RespuestaRapida } from '../../lib/tipos'
import { Aviso } from '../Aviso'
import { Boton } from '../Boton'
import { Esqueleto } from '../EstadoVacio'
import { IconoAnterior, IconoCanal, IconoCerrar, IconoChispa, IconoClip, IconoEnviar, IconoInfo, IconoRayo } from '../Iconos'
import { Burbuja } from './Burbuja'
import { ModalPlantilla } from './ModalPlantilla'

type Props = {
  conversacion: Conversacion
  /** Abre el panel de detalles (en pantallas donde no está siempre a la vista). */
  onDetalles: () => void
}

/** Mensaje que ya se muestra en el chat pero el servidor todavía no confirmó. */
type Pendiente = { clave: string; texto: string; creado_en: string; adjunto?: Pick<Adjunto, 'tipo' | 'nombre'> }

const textos = config.textos.chat

/** ¿Hay conexión a internet? */
function useEnLinea() {
  const [enLinea, setEnLinea] = useState(() => navigator.onLine)
  useEffect(() => {
    const conectar = () => setEnLinea(true)
    const desconectar = () => setEnLinea(false)
    window.addEventListener('online', conectar)
    window.addEventListener('offline', desconectar)
    return () => {
      window.removeEventListener('online', conectar)
      window.removeEventListener('offline', desconectar)
    }
  }, [])
  return enLinea
}

/** Reloj que avanza cada minuto (para que la ventana de 24 horas se cierre sola en pantalla). */
function useAhora() {
  const [ahora, setAhora] = useState(() => Date.now())
  useEffect(() => {
    const cada = window.setInterval(() => setAhora(Date.now()), 60_000)
    return () => window.clearInterval(cada)
  }, [])
  return ahora
}

/**
 * Chat de una conversación.
 *  - Los mensajes llegan en vivo (Supabase Realtime), sin recargar.
 *  - Al enviar, el mensaje aparece al instante como "Enviando…" y se actualiza
 *    con los estados que reporta la plataforma.
 *  - "Sugerir con IA" deja el texto en la caja para revisarlo: nunca se envía solo.
 */
export function Chat({ conversacion, onDetalles }: Props) {
  const id = conversacion.id
  const { usuario } = useAuth()
  const { negocio, puede } = useNegocio()
  const { nombreAgente, actualizar, iaActiva } = useBandeja()
  const enLinea = useEnLinea()
  const ahora = useAhora()

  const claveBorrador = `borrador:${id}`
  const [mensajes, setMensajes] = useState<Mensaje[] | null>(null)
  const [pendientes, setPendientes] = useState<Pendiente[]>([])
  const [texto, setTexto] = useState(() => sessionStorage.getItem(claveBorrador) ?? '')
  const [error, setError] = useState('')
  const [avisoIA, setAvisoIA] = useState('')
  const [resumen, setResumen] = useState('')
  const [ia, setIa] = useState<'sugerir' | 'resumir' | null>(null)
  const [respuestas, setRespuestas] = useState<RespuestaRapida[] | null>(null)
  const [verRespuestas, setVerRespuestas] = useState(false)
  const [reintentando, setReintentando] = useState<number | null>(null)
  const [cambiandoIA, setCambiandoIA] = useState(false)
  /** Archivo elegido para enviar con el próximo mensaje. */
  const [archivo, setArchivo] = useState<File | null>(null)
  const [subiendo, setSubiendo] = useState(false)
  const [verPlantilla, setVerPlantilla] = useState(false)
  const archivoRef = useRef<HTMLInputElement>(null)
  const finalRef = useRef<HTMLDivElement>(null)
  const cajaRef = useRef<HTMLTextAreaElement>(null)
  /** Último envío que no se pudo confirmar: si se reintenta el mismo texto, usa la misma clave. */
  const sinConfirmar = useRef<{ texto: string; clave: string; archivo: File | null; adjunto?: Adjunto } | null>(null)

  const miNombre = (usuario?.user_metadata?.nombre as string | undefined) || usuario?.email || ''

  /** Agrega o actualiza un mensaje en la lista. */
  const poner = useCallback((recibido: Mensaje) => {
    // Los avisos en vivo pueden traer los adjuntos como texto: se dejan siempre como lista
    const adjuntos = typeof recibido.adjuntos === 'string' ? JSON.parse(recibido.adjuntos) : recibido.adjuntos
    const m: Mensaje = { ...recibido, adjuntos: Array.isArray(adjuntos) ? adjuntos : [] }
    setMensajes((lista) => {
      if (!lista) return lista
      const resto = lista.filter((x) => x.id !== m.id)
      return [...resto, m].sort((a, b) => a.creado_en.localeCompare(b.creado_en) || a.id - b.id)
    })
    if (m.idempotency_key) setPendientes((lista) => lista.filter((p) => p.clave !== m.idempotency_key))
  }, [])

  const cargar = useCallback(() => {
    listarMensajes(id)
      .then((lista) => {
        setMensajes(lista)
        const claves = new Set(lista.map((m) => m.idempotency_key))
        setPendientes((actuales) => actuales.filter((p) => !claves.has(p.clave)))
      })
      .catch(() => setError('No se pudieron cargar los mensajes. Revisa tu conexión.'))
  }, [id])

  // Cargar los mensajes y escuchar los cambios en vivo
  useEffect(() => {
    setMensajes(null)
    cargar()

    const canal = supabase
      .channel(`mensajes:${id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'mensajes', filter: `conversacion_id=eq.${id}` },
        (cambio) => {
          if (cambio.eventType === 'DELETE') return cargar()
          poner(cambio.new as Mensaje)
        },
      )
      .subscribe()

    // Al volver a la pestaña o recuperar la conexión, se vuelve a leer por si se perdió algo
    const alVolver = () => document.visibilityState === 'visible' && cargar()
    document.addEventListener('visibilitychange', alVolver)
    window.addEventListener('online', cargar)
    return () => {
      supabase.removeChannel(canal)
      document.removeEventListener('visibilitychange', alVolver)
      window.removeEventListener('online', cargar)
    }
  }, [id, cargar, poner])

  // Al abrir la conversación (y cuando llega un mensaje mientras está abierta) se marca
  // como leída en el CRM y en Zernio
  useEffect(() => {
    if (conversacion.no_leidos === 0 || conversacion.estado === 'cerrada') return
    const espera = window.setTimeout(() => {
      if (document.visibilityState !== 'visible') return
      marcarLeida(id)
        .then(() => actualizar(id))
        .catch(() => undefined)
    }, 400)
    return () => window.clearTimeout(espera)
  }, [id, conversacion.no_leidos, conversacion.estado, actualizar])

  // El texto escrito no se pierde: se guarda mientras se escribe
  useEffect(() => {
    if (texto) sessionStorage.setItem(claveBorrador, texto)
    else sessionStorage.removeItem(claveBorrador)
  }, [texto, claveBorrador])

  // Bajar al último mensaje
  const total = (mensajes?.length ?? 0) + pendientes.length
  useEffect(() => {
    finalRef.current?.scrollIntoView({ block: 'end' })
  }, [total, resumen, verRespuestas])

  const ventana = ventanaDeRespuesta(conversacion, ahora)
  const cerrada = conversacion.estado === 'cerrada'
  const bloqueado = cerrada || ventana === 'cerrada'
  const puedeGestionar = puede('conversaciones.todas') || conversacion.agente_id === usuario?.id

  async function enviar(e?: FormEvent) {
    e?.preventDefault()
    const mensaje = texto.trim()
    const elegido = archivo
    if ((!mensaje && !elegido) || bloqueado || !enLinea || subiendo) return
    if (elegido && conversacion.plataforma === 'tiktok' && (mensaje || tipoDeArchivo(elegido) !== 'image')) {
      return setError(textos.adjuntoTiktok)
    }

    // Si el intento anterior del mismo mensaje no se pudo confirmar, se reusa su clave
    // (y el archivo ya subido): así, si en realidad había llegado al servidor, no sale dos veces.
    const previo = sinConfirmar.current?.texto === mensaje && sinConfirmar.current.archivo === elegido ? sinConfirmar.current : null
    const clave = previo?.clave ?? crypto.randomUUID()
    sinConfirmar.current = null

    setPendientes((lista) => [
      ...lista.filter((p) => p.clave !== clave),
      { clave, texto: mensaje, creado_en: new Date().toISOString(), adjunto: elegido ? { tipo: tipoDeArchivo(elegido), nombre: elegido.name } : undefined },
    ])
    setTexto('')
    setArchivo(null)
    setError('')
    setAvisoIA('')
    setVerRespuestas(false)

    let adjunto = previo?.adjunto
    try {
      if (elegido && !adjunto) {
        setSubiendo(true)
        adjunto = await subirAdjunto(negocio.id, id, elegido)
      }
      poner(await enviarMensaje(id, mensaje, clave, adjunto ? { adjunto } : {}))
      actualizar(id)
    } catch (err) {
      setPendientes((lista) => lista.filter((p) => p.clave !== clave))
      // El texto y el archivo vuelven a la caja para no perderlos
      setTexto((actual) => actual || mensaje)
      setArchivo((actual) => actual ?? elegido)
      setError((err as Error).message)
      if (err instanceof ErrorDeFuncion && err.codigo === 'sin_conexion') sinConfirmar.current = { texto: mensaje, clave, archivo: elegido, adjunto }
      cargar()
    } finally {
      setSubiendo(false)
    }
  }

  function elegirArchivo(e: ChangeEvent<HTMLInputElement>) {
    const elegido = e.target.files?.[0] ?? null
    e.target.value = ''
    if (!elegido) return
    if (elegido.size > MAXIMO_ADJUNTO) return setError('El archivo pesa más de 16 MB. Elige uno más liviano.')
    setError('')
    setArchivo(elegido)
  }

  async function reintentar(m: Mensaje) {
    setReintentando(m.id)
    setError('')
    try {
      poner(await reintentarMensaje(m.id))
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setReintentando(null)
    }
  }

  function alTeclear(e: KeyboardEvent<HTMLTextAreaElement>) {
    // En computador, Enter envía y Mayús+Enter hace un salto de línea. En celular, Enter es un salto de línea.
    const tactil = window.matchMedia('(pointer: coarse)').matches
    if (e.key === 'Enter' && !e.shiftKey && !tactil && !e.nativeEvent.isComposing) {
      e.preventDefault()
      enviar()
    }
  }

  async function abrirRespuestas() {
    setVerRespuestas((v) => !v)
    if (respuestas === null) {
      setRespuestas(await listarRespuestas(negocio.id).catch(() => []))
    }
  }

  function usarRespuesta(r: RespuestaRapida) {
    const listo = aplicarVariables(r.texto, conversacion.contacto?.nombre ?? '', miNombre)
    setTexto((actual) => (actual.trim() ? `${actual.trimEnd()}\n${listo}` : listo))
    setVerRespuestas(false)
    cajaRef.current?.focus()
  }

  async function pedirSugerencia() {
    setIa('sugerir')
    setError('')
    setAvisoIA('')
    try {
      const sugerencia = await sugerirRespuesta(id)
      // Queda en la caja para revisarla y editarla: NUNCA se envía sola
      setTexto((actual) => (actual.trim() ? `${actual.trimEnd()}\n${sugerencia}` : sugerencia))
      setAvisoIA(textos.sugerenciaLista)
      cajaRef.current?.focus()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setIa(null)
    }
  }

  async function pedirResumen() {
    setIa('resumir')
    setError('')
    try {
      setResumen(await resumirConversacion(id))
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setIa(null)
    }
  }

  /** Detiene la IA en esta conversación (queda a cargo de quien lo pide) o la reactiva. */
  async function alternarIA() {
    setError('')
    setCambiandoIA(true)
    try {
      await pausarIA(id, !conversacion.ia_pausada)
      await actualizar(id)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setCambiandoIA(false)
    }
  }

  async function reabrir() {
    setError('')
    try {
      await reabrirConversacion(id)
      await actualizar(id)
    } catch (err) {
      setError((err as Error).message)
    }
  }

  // Mensajes guardados + los que se están enviando, con un separador por día
  const filas = useMemo(() => {
    const claves = new Set((mensajes ?? []).map((m) => m.idempotency_key))
    const enEspera = pendientes
      .filter((p) => !claves.has(p.clave))
      .map((p) => ({
        id: null as number | null, clave: p.clave, direccion: 'saliente' as const, texto: p.texto,
        adjuntos: (p.adjunto ? [p.adjunto] : []) as Adjunto[], plantilla: null as Mensaje['plantilla'],
        estado: 'enviando' as const, autor_id: usuario?.id ?? null, es_ia: false, error: null, creado_en: p.creado_en,
      }))
    return [...(mensajes ?? []).map((m) => ({ ...m, clave: `m${m.id}` })), ...enEspera]
  }, [mensajes, pendientes, usuario?.id])

  const nombre = conversacion.contacto?.nombre ?? 'Contacto'
  const claseAccion =
    'inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-lavado px-3.5 text-[13px] font-medium text-tinta transition hover:bg-lavado-fuerte disabled:cursor-not-allowed disabled:opacity-50'

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Encabezado del chat */}
      <header className="flex items-center gap-3 px-4 py-3.5 sm:px-6">
        <Link
          to="/"
          aria-label={config.textos.bandeja.volver}
          className="-ml-2 flex size-10 shrink-0 items-center justify-center rounded-full text-tinta transition hover:bg-lienzo lg:hidden"
        >
          <IconoAnterior />
        </Link>
        <IconoCanal plataforma={conversacion.plataforma} className="size-10" />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[17px] leading-tight font-semibold tracking-tight">{nombre}</h2>
          <p className="truncate text-[13px] text-tinta-suave">
            {config.textos.canalesNombres[conversacion.plataforma]}, {conversacion.agente_id ? `con ${nombreAgente(conversacion.agente_id)}` : config.textos.bandeja.sinAsignar.toLowerCase()}
            {iaActiva && conversacion.estado === 'abierta' && `, ${conversacion.ia_pausada ? textos.iaDetenida : textos.iaRespondiendo}`}
          </p>
        </div>
        {iaActiva && conversacion.estado === 'abierta' && (
          <button type="button" onClick={alternarIA} disabled={cambiandoIA} className={claseAccion}>
            <IconoChispa className="size-4" />
            {conversacion.ia_pausada ? textos.reactivarIA : textos.detenerIA}
          </button>
        )}
        <button type="button" onClick={onDetalles} className={`${claseAccion} 2xl:hidden`}>
          <IconoInfo className="size-4" />
          {textos.detalles}
        </button>
      </header>

      {/* Mensajes */}
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-white px-4 py-4 sm:px-6" aria-live="polite" aria-label={`Mensajes con ${nombre}`}>
        {mensajes === null ? (
          <Esqueleto filas={4} alto="h-12" />
        ) : (
          filas.map((m, i) => {
            const dia = formatearDia(m.creado_en)
            const cambiaDia = i === 0 || formatearDia(filas[i - 1].creado_en) !== dia
            return (
              <div key={m.clave} className="space-y-3">
                {cambiaDia && <p className="py-1 text-center text-xs font-medium text-tinta-suave first-letter:uppercase">{dia}</p>}
                <Burbuja
                  mensaje={m}
                  autor={
                    m.direccion !== 'saliente'
                      ? undefined
                      : [m.es_ia ? textos.autorIA : m.autor_id ? nombreAgente(m.autor_id) : null, m.plantilla ? textos.autorPlantilla.toLowerCase() : null]
                          .filter(Boolean)
                          .join(', ') || undefined
                  }
                  onReintentar={m.id !== null && m.estado === 'fallo' && !bloqueado ? () => reintentar(m as Mensaje) : undefined}
                  reintentando={reintentando === m.id}
                />
              </div>
            )
          })
        )}
        <div ref={finalRef} />
      </div>

      {/* Caja para responder */}
      <div className="space-y-3 px-4 pt-3 pb-4 sm:px-6 sm:pb-5">
        {!enLinea && <Aviso tipo="error">{textos.sinConexion}</Aviso>}
        {error && <Aviso tipo="error">{error}</Aviso>}

        {resumen && (
          <div className="rounded-2xl bg-primario/5 px-5 py-3.5" role="status">
            <div className="flex items-start justify-between gap-3">
              <p className="text-[13px] font-semibold text-primario">{textos.tituloResumen}</p>
              <button type="button" onClick={() => setResumen('')} aria-label="Cerrar el resumen" className="-mt-1 -mr-2 rounded-full p-1.5 text-tinta-suave hover:bg-white">
                <IconoCerrar className="size-4" />
              </button>
            </div>
            <p className="mt-1 text-[15px] leading-relaxed whitespace-pre-line">{resumen}</p>
          </div>
        )}

        {cerrada ? (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <Aviso tipo="info">{textos.cerrada}</Aviso>
            {puedeGestionar && (
              <Boton variante="secundario" onClick={reabrir}>
                {config.textos.panelContacto.reabrir}
              </Boton>
            )}
          </div>
        ) : ventana === 'cerrada' ? (
          conversacion.plataforma === 'whatsapp' ? (
            // WhatsApp: con la ventana cerrada solo se puede enviar una plantilla aprobada
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <Aviso tipo="info">{textos.ventanaWhatsapp}</Aviso>
              <Boton onClick={() => setVerPlantilla(true)} disabled={!enLinea}>
                {textos.enviarPlantilla}
              </Boton>
            </div>
          ) : (
            <Aviso tipo="info">{conversacion.plataforma === 'tiktok' ? textos.ventanaTiktok : textos.ventanaMeta}</Aviso>
          )
        ) : (
          ventana === 'humano' && <p className="text-xs leading-relaxed text-tinta-suave">{textos.etiquetaHumana}</p>
        )}

        {avisoIA && !bloqueado && <p className="text-xs font-medium text-primario" role="status">{avisoIA}</p>}

        {/* Respuestas rápidas guardadas */}
        {verRespuestas && !bloqueado && (
          <div className="max-h-56 overflow-y-auto rounded-2xl bg-lienzo p-2" role="listbox" aria-label={textos.respuestaRapida}>
            {respuestas === null ? (
              <Esqueleto filas={2} alto="h-10" />
            ) : respuestas.length === 0 ? (
              <p className="px-3 py-4 text-center text-[13px] text-tinta-suave">{textos.sinRespuestas}</p>
            ) : (
              respuestas.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  role="option"
                  aria-selected="false"
                  onClick={() => usarRespuesta(r)}
                  className="block w-full rounded-control px-3 py-2.5 text-left transition hover:bg-white"
                >
                  <span className="block text-[15px] font-medium">{r.titulo}</span>
                  <span className="block truncate text-[13px] text-tinta-suave">{r.texto}</span>
                </button>
              ))
            )}
          </div>
        )}

        <form onSubmit={enviar} className="space-y-3">
          {/* Archivo elegido para enviar */}
          {archivo && !bloqueado && (
            <div className="flex items-center gap-2 rounded-2xl bg-lienzo py-2 pr-2 pl-4 text-[13px]">
              <IconoClip className="size-4 shrink-0 text-tinta-suave" />
              <span className="min-w-0 flex-1 truncate font-medium">{archivo.name}</span>
              <button type="button" onClick={() => setArchivo(null)} aria-label={textos.quitarAdjunto} className="rounded-full p-1.5 text-tinta-suave hover:bg-white">
                <IconoCerrar className="size-4" />
              </button>
            </div>
          )}
          {subiendo && <p className="text-xs font-medium text-tinta-suave" role="status">{textos.subiendo}</p>}
          <input ref={archivoRef} type="file" className="hidden" onChange={elegirArchivo} aria-label={textos.adjuntar} accept="image/*,video/*,audio/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt" />
          <div className="flex items-end gap-2">
            <textarea
              ref={cajaRef}
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              onKeyDown={alTeclear}
              rows={Math.min(6, Math.max(1, texto.split('\n').length))}
              maxLength={4000}
              disabled={bloqueado}
              placeholder={textos.escribir}
              aria-label={textos.escribir}
              className="block min-h-11 min-w-0 flex-1 resize-none rounded-[22px] bg-lienzo px-5 py-2.5 text-[15px] leading-relaxed transition placeholder:text-tinta-suave/60 focus:bg-white focus:ring-2 focus:ring-primario focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
            />
            <Boton type="submit" disabled={bloqueado || !enLinea || subiendo || (!texto.trim() && !archivo)} aria-label={textos.enviar}>
              <IconoEnviar className="size-4" />
              <span className="hidden sm:inline">{textos.enviar}</span>
            </Boton>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => (conversacion.plataforma === 'bluesky' ? setError(textos.sinAdjuntosBluesky) : archivoRef.current?.click())}
              disabled={bloqueado || subiendo}
              className={claseAccion}
            >
              <IconoClip className="size-4" />
              {textos.adjuntar}
            </button>
            {conversacion.plataforma === 'whatsapp' && ventana !== 'cerrada' && (
              <button type="button" onClick={() => setVerPlantilla(true)} disabled={cerrada || !enLinea} className={claseAccion}>
                {textos.enviarPlantilla}
              </button>
            )}
            <button type="button" onClick={abrirRespuestas} disabled={bloqueado} aria-expanded={verRespuestas} className={claseAccion}>
              <IconoRayo className="size-4" />
              {textos.respuestaRapida}
            </button>
            <button type="button" onClick={pedirSugerencia} disabled={bloqueado || ia !== null || !enLinea} className={claseAccion}>
              <IconoChispa className="size-4" />
              {ia === 'sugerir' ? 'Pensando…' : textos.sugerir}
            </button>
            <button type="button" onClick={pedirResumen} disabled={ia !== null || !enLinea} className={claseAccion}>
              {ia === 'resumir' ? 'Resumiendo…' : textos.resumir}
            </button>
          </div>
        </form>
      </div>

      {verPlantilla && (
        <ModalPlantilla
          conversacion={conversacion}
          onCerrar={() => setVerPlantilla(false)}
          onEnviada={(m) => {
            setVerPlantilla(false)
            poner(m)
            actualizar(id)
          }}
        />
      )}
    </div>
  )
}
