import { useEffect, useState } from 'react'
import { config } from '../../config'
import { abrirAdjunto, enlaceDeAdjunto } from '../../lib/crm'
import { formatearHora } from '../../lib/formato'
import type { Adjunto, EstadoMensaje, Mensaje } from '../../lib/tipos'
import { IconoClip } from '../Iconos'

type Props = {
  mensaje: Pick<Mensaje, 'direccion' | 'texto' | 'adjuntos' | 'estado' | 'error' | 'creado_en'> & { id: number | null }
  /** Nombre de quien lo envió desde el CRM (solo en los salientes). */
  autor?: string
  onReintentar?: () => void
  reintentando?: boolean
}

const textos = config.textos.chat

/**
 * Un mensaje del chat: los del cliente a la izquierda y los del negocio a la
 * derecha, con su estado (enviando, enviado, entregado, leído o falló).
 */
export function Burbuja({ mensaje, autor, onReintentar, reintentando }: Props) {
  const saliente = mensaje.direccion === 'saliente'
  const fallo = mensaje.estado === 'fallo'
  const texto = (mensaje.texto ?? '').trim()
  const adjuntos = Array.isArray(mensaje.adjuntos) ? mensaje.adjuntos : []
  // Sticker, reacción o mensaje vacío: se muestra un marcador en vez de texto
  const marcador = !texto ? marcadorDe(adjuntos) : null

  return (
    <div className={`flex flex-col ${saliente ? 'items-end' : 'items-start'}`} data-direccion={mensaje.direccion} data-estado={mensaje.estado}>
      <div
        className={`max-w-[85%] rounded-[20px] px-4 py-2.5 text-[15px] leading-relaxed break-words whitespace-pre-wrap sm:max-w-[75%] ${
          saliente ? `rounded-br-md ${fallo ? 'bg-red-50 text-red-900' : 'bg-primario text-primario-texto'}` : 'rounded-bl-md bg-lienzo text-tinta'
        }`}
      >
        {adjuntos.map((adjunto, i) => (
          <VistaAdjunto key={i} adjunto={adjunto} mensajeId={mensaje.id} indice={i} saliente={saliente} />
        ))}
        {texto}
        {marcador && <span className="italic opacity-80">{marcador}</span>}
      </div>

      <p className={`mt-1 px-1 text-xs ${fallo ? 'text-red-700' : 'text-tinta-suave'}`}>
        {saliente && autor ? `${autor}, ` : ''}
        {formatearHora(mensaje.creado_en)}
        {saliente && <span data-estado-texto>{`, ${config.textos.estadosMensaje[mensaje.estado as EstadoMensaje]}`}</span>}
      </p>

      {fallo && (
        <div className="mt-1 flex max-w-[85%] flex-wrap items-center justify-end gap-x-3 gap-y-1 px-1 sm:max-w-[75%]">
          {mensaje.error && <p className="text-right text-xs text-red-700">{mensaje.error}</p>}
          {onReintentar && (
            <button
              type="button"
              onClick={onReintentar}
              disabled={reintentando}
              className="rounded-full bg-lavado px-3 py-1 text-xs font-medium text-tinta transition hover:bg-lavado-fuerte disabled:opacity-50"
            >
              {reintentando ? 'Reintentando…' : textos.reintentar}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

/** Texto que reemplaza a un mensaje sin texto ("Sticker", "Reaccionó con 👍"...). */
function marcadorDe(adjuntos: Adjunto[]): string | null {
  const m = textos.marcadores
  const primero = adjuntos[0]
  if (!primero) return m.sinTexto
  if (primero.tipo === 'reaction') return `${m.reaccion} ${primero.emoji || 'un emoji'}`
  if (primero.tipo === 'sticker') return m.sticker
  return null
}

const NOMBRES: Record<string, string> = {
  image: textos.marcadores.foto,
  video: textos.marcadores.video,
  audio: textos.marcadores.audio,
  file: textos.marcadores.documento,
}

/**
 * Adjunto: vista previa (fotos) o enlace para abrirlo.
 * Los que envió el equipo están en el depósito de la app (`ruta`) y se abren con un enlace temporal.
 * Los archivos de la app (demo) se muestran directo. Los de las plataformas se
 * piden al servidor (función zernio-adjunto), porque WhatsApp exige la llave
 * de Zernio para descargarlos y los enlaces de Instagram y Facebook caducan.
 */
function VistaAdjunto({ adjunto, mensajeId, indice, saliente }: { adjunto: Adjunto; mensajeId: number | null; indice: number; saliente: boolean }) {
  const local = typeof adjunto.url === 'string' && adjunto.url.startsWith('/')
  const [direccion, setDireccion] = useState<string | null>(local ? adjunto.url! : null)
  const [cargando, setCargando] = useState(false)
  const [error, setError] = useState(false)

  // Al salir del chat se libera la memoria de los archivos descargados
  useEffect(
    () => () => {
      if (direccion?.startsWith('blob:')) URL.revokeObjectURL(direccion)
    },
    [direccion],
  )

  if (adjunto.tipo === 'reaction' || adjunto.tipo === 'sticker') return null
  if (!adjunto.url && !adjunto.ruta) return <p className="italic opacity-80">{NOMBRES[adjunto.tipo] ?? textos.marcadores.adjunto}</p>

  const nombre = adjunto.nombre || NOMBRES[adjunto.tipo] || textos.marcadores.adjunto
  const claseEnlace = `inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-[13px] font-medium transition ${
    saliente ? 'bg-primario-texto/15 hover:bg-primario-texto/25' : 'bg-white hover:bg-lavado'
  }`

  async function abrir() {
    if (!mensajeId) return
    setCargando(true)
    setError(false)
    try {
      const url = adjunto.ruta ? await enlaceDeAdjunto(adjunto.ruta) : await abrirAdjunto(mensajeId, indice)
      setDireccion(url)
      // Fotos y audios se muestran en el chat; lo demás se abre en otra pestaña
      if (adjunto.tipo !== 'image' && adjunto.tipo !== 'audio') window.open(url, '_blank', 'noopener')
    } catch {
      setError(true)
    } finally {
      setCargando(false)
    }
  }

  return (
    <div className="mb-1.5 last:mb-0">
      {direccion && adjunto.tipo === 'image' ? (
        <a href={direccion} target="_blank" rel="noreferrer">
          <img src={direccion} alt={nombre} className="max-h-64 w-auto max-w-full rounded-control object-contain" />
        </a>
      ) : direccion && adjunto.tipo === 'audio' ? (
        <audio controls src={direccion} className="max-w-full" />
      ) : direccion ? (
        <a href={direccion} target="_blank" rel="noreferrer" className={claseEnlace}>
          <IconoClip className="size-4" />
          {textos.verAdjunto} {nombre.toLowerCase()}
        </a>
      ) : (
        <button type="button" onClick={abrir} disabled={cargando} className={claseEnlace}>
          <IconoClip className="size-4" />
          {cargando ? 'Abriendo…' : `${textos.verAdjunto} ${nombre.toLowerCase()}`}
        </button>
      )}
      {/* Audio del cliente convertido a texto por la IA */}
      {adjunto.transcripcion && (
        <p className="mt-1.5 text-[13px] leading-relaxed opacity-80" data-transcripcion>
          <span className="font-medium">{textos.transcripcion}</span> {adjunto.transcripcion}
        </p>
      )}
      {error && <p className="mt-1 text-xs opacity-80">{textos.adjuntoNoDisponible}</p>}
    </div>
  )
}
