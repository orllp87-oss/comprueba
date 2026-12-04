import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Aviso } from '../components/Aviso'
import { Boton } from '../components/Boton'
import { EncabezadoPagina } from '../components/EncabezadoPagina'
import { IconoChispa, IconoEnviar } from '../components/Iconos'
import { config } from '../config'
import { preguntarIA, type MensajeChat } from '../lib/ia'

/**
 * Chat con la IA.
 * Cada pregunta viaja a la función del servidor `asistente-ia`
 * (la llave de la IA nunca está en el navegador).
 */
export function Asistente() {
  const textos = config.textos.asistente
  const [mensajes, setMensajes] = useState<MensajeChat[]>([])
  const [pregunta, setPregunta] = useState('')
  const [pensando, setPensando] = useState(false)
  const [error, setError] = useState('')
  const finalRef = useRef<HTMLDivElement>(null)

  // Baja automáticamente al último mensaje
  useEffect(() => {
    finalRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [mensajes, pensando])

  async function enviar(e: FormEvent) {
    e.preventDefault()
    const texto = pregunta.trim()
    if (!texto || pensando) return

    const conversacion: MensajeChat[] = [...mensajes, { rol: 'usuario', texto }]
    setMensajes(conversacion)
    setPregunta('')
    setError('')
    setPensando(true)

    try {
      // Enviamos los últimos 10 mensajes para que la IA tenga contexto
      const respuesta = await preguntarIA(conversacion.slice(-10))
      setMensajes([...conversacion, { rol: 'asistente', texto: respuesta }])
    } catch (err) {
      setError((err as Error).message)
      // Devolvemos la pregunta al campo para poder reintentar
      setMensajes(mensajes)
      setPregunta(texto)
    } finally {
      setPensando(false)
    }
  }

  return (
    <div className="flex h-full flex-col">
      <EncabezadoPagina titulo={textos.titulo} descripcion={textos.descripcion} />

      <div className="flex min-h-[32rem] flex-1 flex-col overflow-hidden rounded-tarjeta bg-white">
        {/* Mensajes */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5 sm:p-8" aria-live="polite">
          <Burbuja rol="asistente" texto={textos.bienvenida} />
          {mensajes.map((m, i) => (
            <Burbuja key={i} rol={m.rol} texto={m.texto} />
          ))}
          {pensando && (
            <div className="flex items-center gap-1.5 pl-12">
              <span className="size-2 animate-bounce rounded-full bg-tinta-suave/40" />
              <span className="size-2 animate-bounce rounded-full bg-tinta-suave/40 [animation-delay:150ms]" />
              <span className="size-2 animate-bounce rounded-full bg-tinta-suave/40 [animation-delay:300ms]" />
            </div>
          )}
          <div ref={finalRef} />
        </div>

        {/* Caja para escribir */}
        <form onSubmit={enviar} className="space-y-3 px-4 pt-2 pb-4 sm:px-6 sm:pb-6">
          {error && <Aviso tipo="error">{error}</Aviso>}
          <div className="flex gap-2">
            <input
              value={pregunta}
              onChange={(e) => setPregunta(e.target.value)}
              placeholder={textos.placeholder}
              maxLength={4000}
              aria-label={textos.placeholder}
              className="h-11 min-w-0 flex-1 rounded-full bg-lienzo px-5 text-[15px] transition placeholder:text-tinta-suave/60 focus:bg-white focus:ring-2 focus:ring-primario focus:outline-none"
            />
            <Boton type="submit" cargando={pensando} disabled={!pregunta.trim()}>
              {!pensando && <IconoEnviar className="size-4" />}
              <span className="hidden sm:inline">{textos.boton}</span>
            </Boton>
          </div>
        </form>
      </div>
    </div>
  )
}

/** Un mensaje del chat. */
function Burbuja({ rol, texto }: MensajeChat) {
  const esUsuario = rol === 'usuario'
  return (
    <div className={`flex items-start gap-3 ${esUsuario ? 'flex-row-reverse' : ''}`}>
      {!esUsuario && (
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primario/10 text-primario">
          <IconoChispa className="size-4" />
        </span>
      )}
      <div
        className={`max-w-[85%] rounded-[20px] px-4 py-3 text-[15px] leading-relaxed whitespace-pre-wrap sm:max-w-[75%] ${
          esUsuario
            ? 'rounded-tr-md bg-primario text-primario-texto'
            : 'rounded-tl-md bg-lienzo text-tinta'
        }`}
      >
        {!esUsuario && (
          <p className="mb-1 text-[13px] font-semibold text-primario">{config.ia.nombreAsistente}</p>
        )}
        {texto}
      </div>
    </div>
  )
}
