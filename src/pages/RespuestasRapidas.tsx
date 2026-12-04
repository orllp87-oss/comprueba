import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { AreaTexto } from '../components/AreaTexto'
import { Aviso } from '../components/Aviso'
import { Boton } from '../components/Boton'
import { Campo } from '../components/Campo'
import { EncabezadoPagina } from '../components/EncabezadoPagina'
import { EstadoVacio, Esqueleto } from '../components/EstadoVacio'
import { IconoMas, IconoRayo } from '../components/Iconos'
import { Modal } from '../components/Modal'
import { RequierePermiso } from '../components/Rutas'
import { Tarjeta } from '../components/Tarjeta'
import { config } from '../config'
import { borrarRespuesta, guardarRespuesta, listarRespuestas } from '../lib/crm'
import { useNegocio } from '../lib/negocio'
import type { RespuestaRapida } from '../lib/tipos'

/**
 * Respuestas rápidas (PRD 3.5): título y texto, con las variables {nombre} y {agente}.
 * El Dueño las crea, edita y borra aquí; todos las usan desde el chat.
 */
export function RespuestasRapidas() {
  return (
    <RequierePermiso permiso="respuestas.editar">
      <ContenidoRespuestas />
    </RequierePermiso>
  )
}

function ContenidoRespuestas() {
  const textos = config.textos.respuestas
  const { negocio } = useNegocio()
  const [respuestas, setRespuestas] = useState<RespuestaRapida[] | null>(null)
  /** null = cerrado, 'nueva' = crear, o la respuesta que se edita */
  const [editando, setEditando] = useState<RespuestaRapida | 'nueva' | null>(null)
  const [error, setError] = useState('')

  const cargar = useCallback(() => {
    listarRespuestas(negocio.id)
      .then(setRespuestas)
      .catch(() => setError('No se pudieron cargar las respuestas rápidas. Revisa tu conexión.'))
  }, [negocio.id])

  useEffect(() => {
    setRespuestas(null)
    cargar()
  }, [cargar])

  async function borrar(r: RespuestaRapida) {
    if (!window.confirm(textos.confirmarBorrar)) return
    setError('')
    try {
      await borrarRespuesta(r.id)
      cargar()
    } catch (err) {
      setError((err as Error).message)
    }
  }

  const botonNueva = (
    <Boton onClick={() => setEditando('nueva')}>
      <IconoMas className="size-4" />
      {textos.nueva}
    </Boton>
  )

  return (
    <>
      <EncabezadoPagina titulo={textos.titulo} descripcion={textos.descripcion} acciones={botonNueva} />
      {error && (
        <div className="mb-6">
          <Aviso tipo="error">{error}</Aviso>
        </div>
      )}
      <Tarjeta>
        {respuestas === null ? (
          !error && <Esqueleto filas={4} alto="h-16" />
        ) : respuestas.length === 0 ? (
          <EstadoVacio Icono={IconoRayo} titulo={textos.vacio} texto={textos.vacioTexto} accion={botonNueva} />
        ) : (
          <ul className="-my-1 divide-y divide-linea">
            {respuestas.map((r) => (
              <li key={r.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="text-[15px] font-medium">{r.titulo}</p>
                  <p className="mt-0.5 text-[13px] leading-relaxed break-words whitespace-pre-line text-tinta-suave">{r.texto}</p>
                </div>
                <div className="flex shrink-0 gap-2">
                  <Boton variante="secundario" tamano="chico" onClick={() => setEditando(r)}>
                    Editar
                  </Boton>
                  <Boton variante="secundario" tamano="chico" onClick={() => borrar(r)} aria-label={`Borrar ${r.titulo}`}>
                    Borrar
                  </Boton>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Tarjeta>

      {editando && (
        <FormularioRespuesta
          respuesta={editando === 'nueva' ? null : editando}
          onCerrar={() => setEditando(null)}
          onGuardada={() => {
            setEditando(null)
            cargar()
          }}
        />
      )}
    </>
  )
}

function FormularioRespuesta({ respuesta, onCerrar, onGuardada }: { respuesta: RespuestaRapida | null; onCerrar: () => void; onGuardada: () => void }) {
  const textos = config.textos.respuestas
  const { negocio } = useNegocio()
  const [titulo, setTitulo] = useState(respuesta?.titulo ?? '')
  const [texto, setTexto] = useState(respuesta?.texto ?? '')
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')

  async function guardar(e: FormEvent) {
    e.preventDefault()
    if (!titulo.trim() || !texto.trim()) return setError('Escribe el título y el texto.')
    setError('')
    setGuardando(true)
    try {
      await guardarRespuesta(negocio.id, respuesta?.id ?? null, titulo, texto)
      onGuardada()
    } catch (err) {
      setError((err as Error).message)
      setGuardando(false)
    }
  }

  return (
    <Modal titulo={respuesta ? textos.editar : textos.nueva} onCerrar={onCerrar}>
      <form onSubmit={guardar} className="space-y-4" noValidate>
        {error && <Aviso tipo="error">{error}</Aviso>}
        <Campo etiqueta={textos.campoTitulo} value={titulo} onChange={(e) => setTitulo(e.target.value)} maxLength={80} autoFocus placeholder="Ej: Saludo" />
        <AreaTexto
          etiqueta={textos.campoTexto} value={texto} onChange={(e) => setTexto(e.target.value)} maxLength={2000} rows={5}
          ayuda={textos.ayudaVariables} placeholder="Ej: ¡Hola {nombre}! Soy {agente}, ¿en qué te ayudo?"
        />
        <div className="flex justify-end gap-2 pt-2">
          <Boton type="button" variante="secundario" onClick={onCerrar}>
            Cancelar
          </Boton>
          <Boton type="submit" cargando={guardando}>
            Guardar
          </Boton>
        </div>
      </form>
    </Modal>
  )
}
