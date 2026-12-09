import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Aviso } from '../components/Aviso'
import { Boton } from '../components/Boton'
import { Campo } from '../components/Campo'
import { EncabezadoPagina } from '../components/EncabezadoPagina'
import { Codigo } from '../components/Codigo'
import { Interruptor } from '../components/Interruptor'
import { Modal } from '../components/Modal'
import { RequierePermiso } from '../components/Rutas'
import { Tarjeta } from '../components/Tarjeta'
import { config } from '../config'
import {
  borrarAviso, crearLlaveApi, guardarAviso, listarAvisos, listarLlavesApi, momento, probarAviso, revocarLlaveApi, URL_API,
  type AvisoSaliente, type LlaveApi,
} from '../lib/conexiones'
import { useNegocio } from '../lib/negocio'

const textos = config.textos.conexiones

/**
 * Conexiones: llaves de API para que otras apps usen los datos de este negocio,
 * y avisos (webhooks) para que esta app les cuente lo que pasa. Solo el Dueño.
 * (Pantalla común a todas las apps: conviene pasarla a app-base.)
 */
export function Conexiones() {
  return (
    <RequierePermiso permiso="conexiones.gestionar">
      <ContenidoConexiones />
    </RequierePermiso>
  )
}

function ContenidoConexiones() {
  const { negocio } = useNegocio()
  const [llaves, setLlaves] = useState<LlaveApi[] | null>(null)
  const [avisos, setAvisos] = useState<AvisoSaliente[] | null>(null)
  const [creandoLlave, setCreandoLlave] = useState(false)
  /** null = cerrado, 'nuevo' = crear, o el aviso que se edita */
  const [editando, setEditando] = useState<AvisoSaliente | 'nuevo' | null>(null)
  const [ocupado, setOcupado] = useState<string | null>(null)
  const [resultado, setResultado] = useState<{ tipo: 'exito' | 'error'; texto: string } | null>(null)

  const cargar = useCallback(async () => {
    try {
      const [l, a] = await Promise.all([listarLlavesApi(negocio.id), listarAvisos(negocio.id)])
      setLlaves(l)
      setAvisos(a)
    } catch {
      setResultado({ tipo: 'error', texto: 'No se pudieron cargar las conexiones. Revisa tu conexión.' })
    }
  }, [negocio.id])

  useEffect(() => {
    setLlaves(null)
    setAvisos(null)
    cargar()
  }, [cargar])

  /** Ejecuta una acción, muestra el resultado y vuelve a leer las listas. */
  async function hacer(clave: string, accion: () => Promise<void>, exito?: string) {
    setResultado(null)
    setOcupado(clave)
    try {
      await accion()
      if (exito) setResultado({ tipo: 'exito', texto: exito })
    } catch (err) {
      setResultado({ tipo: 'error', texto: (err as Error).message })
    } finally {
      await cargar()
      setOcupado(null)
    }
  }

  return (
    <>
      <EncabezadoPagina titulo={textos.titulo} descripcion={textos.descripcion} />

      <div className="space-y-4">
        {resultado && <Aviso tipo={resultado.tipo}>{resultado.texto}</Aviso>}

        {/* Llaves de API */}
        <Tarjeta
          titulo={textos.tituloLlaves}
          descripcion={textos.textoLlaves}
          acciones={
            <Boton onClick={() => setCreandoLlave(true)}>
              {textos.nuevaLlave}
            </Boton>
          }
        >
          <div className="space-y-5">
            <div className="space-y-2 text-[15px] text-tinta-suave">
              <p className="text-[13px] font-medium">{textos.direccion}</p>
              <Codigo texto={URL_API} />
            </div>
            {llaves === null ? (
              <p className="text-[15px] text-tinta-suave">Cargando…</p>
            ) : llaves.length === 0 ? (
              <p className="text-[15px] text-tinta-suave">{textos.sinLlaves}</p>
            ) : (
              <ul className="-my-1 divide-y divide-linea" aria-label={textos.tituloLlaves}>
                {llaves.map((l) => (
                  <li key={l.id} className="flex flex-col gap-2 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <p className={`text-[15px] font-medium ${l.revocada_en ? 'text-tinta-suave line-through' : ''}`}>{l.nombre}</p>
                      <p className="cifras text-[13px] break-all text-tinta-suave">
                        {l.prefijo}…, {l.permisos.map((p) => textos.permisos[p]).join(' y ')},{' '}
                        {l.ultimo_uso_en ? `${textos.ultimoUso} ${momento(l.ultimo_uso_en)}` : textos.sinUso}
                      </p>
                    </div>
                    {l.revocada_en ? (
                      <span className="shrink-0 text-[13px] text-tinta-suave">{textos.revocada}</span>
                    ) : (
                      <Boton
                        variante="secundario" tamano="chico" cargando={ocupado === `llave-${l.id}`} aria-label={`${textos.revocar} ${l.nombre}`}
                        onClick={() => window.confirm(textos.confirmarRevocar) && hacer(`llave-${l.id}`, () => revocarLlaveApi(l.id))}
                      >
                        {textos.revocar}
                      </Boton>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Tarjeta>

        {/* Avisos a otras apps */}
        <Tarjeta
          titulo={textos.tituloAvisos}
          descripcion={textos.textoAvisos}
          acciones={
            <Boton onClick={() => setEditando('nuevo')}>
              {textos.nuevoAviso}
            </Boton>
          }
        >
          {avisos === null ? (
            <p className="text-[15px] text-tinta-suave">Cargando…</p>
          ) : avisos.length === 0 ? (
            <p className="text-[15px] text-tinta-suave">{textos.sinAvisos}</p>
          ) : (
            <ul className="-my-1 divide-y divide-linea" aria-label={textos.tituloAvisos}>
              {avisos.map((a) => (
                <li key={a.id} className="flex flex-col gap-3 py-4 lg:flex-row lg:items-center lg:justify-between">
                  <div className="min-w-0">
                    <p className="text-[15px] font-medium">{a.nombre}</p>
                    <p className="text-[13px] break-all text-tinta-suave">{a.url}</p>
                    <p className="mt-0.5 text-[13px] text-tinta-suave">
                      {a.eventos.length === 0 ? textos.todosLosEventos : a.eventos.map((e) => textos.eventos[e] ?? e).join(', ')}
                    </p>
                    <p className={`mt-0.5 text-[13px] ${a.ultimo_error ? 'text-red-700' : 'text-tinta-suave'}`} data-estado-aviso>
                      {!a.activo
                        ? textos.pausado
                        : a.ultimo_envio_en === null
                          ? textos.estadoSinEnvios
                          : a.ultimo_error
                            ? `${textos.estadoMal} ${a.ultimo_error}`
                            : `${textos.estadoBien}, ${momento(a.ultimo_envio_en)}`}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-2">
                    <Boton
                      variante="secundario" tamano="chico" disabled={!a.activo} cargando={ocupado === `probar-${a.id}`}
                      onClick={() => hacer(`probar-${a.id}`, () => probarAviso(a.id), textos.pruebaEnviada)}
                    >
                      {textos.probar}
                    </Boton>
                    <Boton variante="secundario" tamano="chico" onClick={() => setEditando(a)} aria-label={`Editar ${a.nombre}`}>
                      Editar
                    </Boton>
                    <Boton
                      variante="secundario" tamano="chico" cargando={ocupado === `borrar-${a.id}`} aria-label={`${textos.borrar} ${a.nombre}`}
                      onClick={() => window.confirm(textos.confirmarBorrar) && hacer(`borrar-${a.id}`, () => borrarAviso(a.id))}
                    >
                      {textos.borrar}
                    </Boton>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Tarjeta>

        {/* Cómo conectar dos apps */}
        <Tarjeta titulo={textos.tituloGuia}>
          <ol className="space-y-3 text-[15px] leading-relaxed text-tinta-suave">
            {textos.guia.map((paso, i) => (
              <li key={paso} className="flex gap-3">
                <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-lavado text-[13px] font-semibold text-tinta" aria-hidden>
                  {i + 1}
                </span>
                <span className="pt-0.5">{paso}</span>
              </li>
            ))}
          </ol>
        </Tarjeta>
      </div>

      {creandoLlave && (
        <ModalLlave
          onCerrar={() => {
            setCreandoLlave(false)
            cargar()
          }}
        />
      )}
      {editando && (
        <ModalAviso
          aviso={editando === 'nuevo' ? null : editando}
          onCerrar={() => setEditando(null)}
          onGuardado={() => {
            setEditando(null)
            cargar()
          }}
        />
      )}
    </>
  )
}

/** Crea una llave y la muestra una sola vez para copiarla. */
function ModalLlave({ onCerrar }: { onCerrar: () => void }) {
  const { negocio } = useNegocio()
  const [nombre, setNombre] = useState('')
  const [leer, setLeer] = useState(true)
  const [escribir, setEscribir] = useState(true)
  const [llave, setLlave] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')

  async function crear(e: FormEvent) {
    e.preventDefault()
    if (!nombre.trim()) return setError('Escribe para qué app es la llave.')
    if (!leer && !escribir) return setError('Elige al menos un permiso.')
    setError('')
    setGuardando(true)
    try {
      setLlave(await crearLlaveApi(negocio.id, nombre, [...(leer ? ['leer'] : []), ...(escribir ? ['escribir'] : [])]))
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setGuardando(false)
    }
  }

  if (llave) {
    return (
      <Modal titulo={textos.llaveCreada} descripcion={textos.llaveCreadaTexto} onCerrar={onCerrar}>
        <div className="space-y-5">
          <div data-llave-nueva>
            <Codigo texto={llave} />
          </div>
          <div className="flex justify-end">
            <Boton onClick={onCerrar}>Listo</Boton>
          </div>
        </div>
      </Modal>
    )
  }

  return (
    <Modal titulo={textos.nuevaLlave} onCerrar={onCerrar}>
      <form onSubmit={crear} className="space-y-5" noValidate>
        {error && <Aviso tipo="error">{error}</Aviso>}
        <Campo etiqueta={textos.campoNombreLlave} value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={80} autoFocus placeholder="Ej: Agenda y reservas" />
        <Interruptor etiqueta={textos.permisoLeer} activo={leer} onCambiar={setLeer} />
        <Interruptor etiqueta={textos.permisoEscribir} activo={escribir} onCambiar={setEscribir} />
        <div className="flex justify-end gap-2 pt-2">
          <Boton type="button" variante="secundario" onClick={onCerrar}>
            Cancelar
          </Boton>
          <Boton type="submit" cargando={guardando}>
            {textos.crearLlave}
          </Boton>
        </div>
      </form>
    </Modal>
  )
}

/** Crea o edita un aviso a otra app. */
function ModalAviso({ aviso, onCerrar, onGuardado }: { aviso: AvisoSaliente | null; onCerrar: () => void; onGuardado: () => void }) {
  const { negocio } = useNegocio()
  const [nombre, setNombre] = useState(aviso?.nombre ?? '')
  const [url, setUrl] = useState(aviso?.url ?? '')
  const [llaveDestino, setLlaveDestino] = useState(aviso?.llave_destino ?? '')
  const [eventos, setEventos] = useState<string[]>(aviso?.eventos ?? [])
  const [activo, setActivo] = useState(aviso?.activo ?? true)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')

  async function guardar(e: FormEvent) {
    e.preventDefault()
    if (!nombre.trim() || !url.trim()) return setError('Escribe el nombre y la dirección.')
    setError('')
    setGuardando(true)
    try {
      await guardarAviso(negocio.id, aviso?.id ?? null, { nombre, url, llave_destino: llaveDestino, eventos, activo })
      onGuardado()
    } catch (err) {
      setError((err as Error).message)
      setGuardando(false)
    }
  }

  return (
    <Modal titulo={aviso ? textos.editarAviso : textos.nuevoAviso} onCerrar={onCerrar}>
      <form onSubmit={guardar} className="space-y-4" noValidate>
        {error && <Aviso tipo="error">{error}</Aviso>}
        <Campo etiqueta={textos.campoNombreAviso} value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={80} autoFocus placeholder="Ej: Agenda y reservas" />
        <Campo etiqueta={textos.campoUrl} ayuda={textos.ayudaUrl} type="url" value={url} onChange={(e) => setUrl(e.target.value)} maxLength={500} placeholder="https://…/functions/v1/api/eventos" />
        <Campo etiqueta={textos.campoLlaveDestino} ayuda={textos.ayudaLlaveDestino} value={llaveDestino} onChange={(e) => setLlaveDestino(e.target.value)} maxLength={200} placeholder="via_…" autoComplete="off" />
        {Object.keys(textos.eventos).length > 0 && (
        <fieldset>
          <legend className="mb-2 text-[13px] font-medium text-tinta-suave">{textos.campoEventos}</legend>
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(textos.eventos).map(([clave, texto]) => {
              const elegido = eventos.includes(clave)
              return (
                <button
                  key={clave}
                  type="button"
                  aria-pressed={elegido}
                  onClick={() => setEventos(elegido ? eventos.filter((x) => x !== clave) : [...eventos, clave])}
                  className={`h-9 rounded-full px-3.5 text-[13px] font-medium transition ${elegido ? 'bg-primario text-primario-texto' : 'bg-lavado text-tinta hover:bg-lavado-fuerte'}`}
                >
                  {texto}
                </button>
              )
            })}
          </div>
          <p className="mt-2 text-[13px] text-tinta-suave">{textos.ayudaEventos}</p>
        </fieldset>
        )}
        {aviso && (
          <>
            <Interruptor etiqueta={textos.activo} activo={activo} onCambiar={setActivo} />
            <div className="space-y-2 text-[15px] text-tinta-suave">
              <p className="text-[13px] font-medium">{textos.secreto}</p>
              <Codigo texto={aviso.secreto} />
            </div>
          </>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <Boton type="button" variante="secundario" onClick={onCerrar}>
            Cancelar
          </Boton>
          <Boton type="submit" cargando={guardando}>
            {textos.guardar}
          </Boton>
        </div>
      </form>
    </Modal>
  )
}
