import { useEffect, useRef, useState, type FormEvent } from 'react'
import { config } from '../../config'
import { enviarMensaje, ErrorDeFuncion, listarPlantillas, textoDePlantilla } from '../../lib/crm'
import { useNegocio } from '../../lib/negocio'
import type { Conversacion, Mensaje, Plantilla } from '../../lib/tipos'
import { Aviso } from '../Aviso'
import { Boton } from '../Boton'
import { Campo } from '../Campo'
import { Esqueleto } from '../EstadoVacio'
import { Modal } from '../Modal'
import { Selector } from '../Selector'

type Props = {
  conversacion: Conversacion
  onCerrar: () => void
  onEnviada: (mensaje: Mensaje) => void
}

const textos = config.textos.chat

/**
 * Enviar una plantilla de WhatsApp aprobada por Meta. Es lo único que WhatsApp
 * permite cuando pasaron más de 24 horas desde el último mensaje del cliente.
 */
export function ModalPlantilla({ conversacion, onCerrar, onEnviada }: Props) {
  const { negocio } = useNegocio()
  const [plantillas, setPlantillas] = useState<Plantilla[] | null>(null)
  const [elegida, setElegida] = useState<Plantilla | null>(null)
  const [variables, setVariables] = useState<string[]>([])
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState('')
  /** Clave del envío: si se pulsa dos veces o se reintenta, el mensaje sale una sola vez. */
  const clave = useRef(crypto.randomUUID())

  const primerNombre = (conversacion.contacto?.nombre ?? '').trim().split(/\s+/)[0] ?? ''

  function elegir(p: Plantilla | null) {
    setElegida(p)
    // El primer dato suele ser el nombre del cliente: se deja escrito para ahorrar tiempo
    setVariables(p ? Array.from({ length: p.variables }, (_, i) => (i === 0 && /^hola\s*\{\{1\}\}/i.test(p.cuerpo) ? primerNombre : '')) : [])
    clave.current = crypto.randomUUID()
  }

  useEffect(() => {
    listarPlantillas(negocio.id)
      .then((lista) => {
        const utiles = lista.filter((p) => p.canal_id === conversacion.canal_id && p.estado === 'APPROVED' && p.compatible)
        setPlantillas(utiles)
        if (utiles.length > 0) elegir(utiles[0])
      })
      .catch(() => setError('No se pudieron cargar las plantillas. Revisa tu conexión.'))
    // Solo al abrir la ventana
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [negocio.id, conversacion.canal_id])

  async function enviar(e: FormEvent) {
    e.preventDefault()
    if (!elegida) return
    if (variables.some((v) => !v.trim())) return setError('Completa todos los datos de la plantilla.')
    setError('')
    setEnviando(true)
    try {
      onEnviada(await enviarMensaje(conversacion.id, '', clave.current, { plantilla_id: elegida.id, variables: variables.map((v) => v.trim()) }))
    } catch (err) {
      setError((err as Error).message)
      // Sin conexión no se sabe si llegó: se conserva la clave para no enviar dos veces
      if (!(err instanceof ErrorDeFuncion && err.codigo === 'sin_conexion')) clave.current = crypto.randomUUID()
      setEnviando(false)
    }
  }

  return (
    <Modal titulo={textos.tituloPlantilla} onCerrar={onCerrar}>
      {plantillas === null ? (
        error ? <Aviso tipo="error">{error}</Aviso> : <Esqueleto filas={3} alto="h-12" />
      ) : plantillas.length === 0 ? (
        <p className="text-[15px] leading-relaxed text-tinta-suave">{textos.sinPlantillas}</p>
      ) : (
        <form onSubmit={enviar} className="space-y-4" noValidate>
          {error && <Aviso tipo="error">{error}</Aviso>}
          <Selector
            etiqueta={textos.elegirPlantilla}
            value={String(elegida?.id ?? '')}
            onChange={(e) => elegir(plantillas.find((p) => String(p.id) === e.target.value) ?? null)}
            opciones={plantillas.map((p) => ({ valor: String(p.id), texto: p.nombre.replaceAll('_', ' ') }))}
          />
          {variables.map((valor, i) => (
            <Campo
              key={i}
              etiqueta={`${textos.datoPlantilla} ${i + 1}`}
              value={valor}
              maxLength={300}
              onChange={(e) => setVariables((lista) => lista.map((v, j) => (j === i ? e.target.value : v)))}
            />
          ))}
          {elegida && (
            <div>
              <p className="mb-2 text-[13px] font-medium text-tinta-suave">{textos.vistaPrevia}</p>
              <p className="rounded-[20px] rounded-br-md bg-primario px-4 py-2.5 text-[15px] leading-relaxed break-words whitespace-pre-wrap text-primario-texto" data-vista-previa>
                {textoDePlantilla(elegida.cuerpo, variables)}
              </p>
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Boton type="button" variante="secundario" onClick={onCerrar}>
              Cancelar
            </Boton>
            <Boton type="submit" cargando={enviando}>
              {textos.enviarPlantilla}
            </Boton>
          </div>
        </form>
      )}
    </Modal>
  )
}
