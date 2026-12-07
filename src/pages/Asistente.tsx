import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { AreaTexto } from '../components/AreaTexto'
import { Aviso } from '../components/Aviso'
import { Boton } from '../components/Boton'
import { EncabezadoPagina } from '../components/EncabezadoPagina'
import { Esqueleto } from '../components/EstadoVacio'
import { RequierePermiso } from '../components/Rutas'
import { Interruptor } from '../components/Interruptor'
import { Tarjeta } from '../components/Tarjeta'
import { config } from '../config'
import { guardarAjustesIA, leerAjustesIA, leerEstadoIA } from '../lib/crm'
import { formatearMomento } from '../lib/formato'
import { useNegocio } from '../lib/negocio'
import type { AjustesIA, EstadoIA } from '../lib/tipos'

/**
 * Asistente IA: la IA que responde sola a los clientes.
 *  - El Dueño la enciende o la apaga y le escribe qué debe saber del negocio.
 *  - La respuesta la genera y la envía el servidor (supabase/functions):
 *    la llave de la IA nunca llega al navegador.
 *  - La tarjeta "Conexión con la IA" dice si la llave ya está guardada y cómo conectarla.
 *  - En cada chat hay un botón "Detener IA" para que una persona tome la conversación.
 */
export function Asistente() {
  return (
    <RequierePermiso permiso="negocio.editar">
      <ContenidoAsistente />
    </RequierePermiso>
  )
}

function ContenidoAsistente() {
  const textos = config.textos.asistente
  const { negocio } = useNegocio()
  const [ajustes, setAjustes] = useState<AjustesIA | null>(null)
  const [instrucciones, setInstrucciones] = useState('')
  const [ocupado, setOcupado] = useState<'estado' | 'guardar' | 'opciones' | null>(null)
  // Conexión con la IA: undefined = revisando, null = no se pudo revisar
  const [conexion, setConexion] = useState<EstadoIA | null | undefined>(undefined)
  const [resultado, setResultado] = useState<{ tipo: 'exito' | 'error'; texto: string } | null>(null)

  const cargar = useCallback(async () => {
    try {
      const leidos = await leerAjustesIA(negocio.id)
      setAjustes(leidos)
      setInstrucciones(leidos.instrucciones)
    } catch {
      setResultado({ tipo: 'error', texto: 'No se pudieron cargar los ajustes de la IA. Revisa tu conexión.' })
    }
  }, [negocio.id])

  useEffect(() => {
    setAjustes(null)
    cargar()
  }, [cargar])

  /** Pregunta al servidor si ya hay una llave de IA guardada. */
  const revisarConexion = useCallback(async () => {
    setConexion(undefined)
    try {
      setConexion(await leerEstadoIA())
    } catch {
      setConexion(null)
    }
  }, [])

  useEffect(() => {
    revisarConexion()
  }, [revisarConexion])

  /** Guarda y vuelve a leer. `activa` cambia el interruptor; las instrucciones se guardan siempre. */
  async function guardar(activa: boolean, que: 'estado' | 'guardar') {
    setResultado(null)
    setOcupado(que)
    try {
      await guardarAjustesIA(negocio.id, activa, instrucciones)
      await cargar()
      if (que === 'guardar') setResultado({ tipo: 'exito', texto: textos.guardado })
    } catch (err) {
      setResultado({ tipo: 'error', texto: (err as Error).message })
    } finally {
      setOcupado(null)
    }
  }

  /** Cambia una opción (solo fuera de horario, traspaso) y la guarda al momento. */
  async function cambiarOpcion(opcion: { solo_fuera_de_horario?: boolean; traspaso?: boolean }) {
    if (!ajustes) return
    setResultado(null)
    setOcupado('opciones')
    try {
      // Las instrucciones se guardan como estaban: lo que esté a medio escribir no se toca
      await guardarAjustesIA(negocio.id, ajustes.activa, ajustes.instrucciones, opcion)
      setAjustes({ ...ajustes, ...opcion })
      setResultado({ tipo: 'exito', texto: textos.opcionesGuardadas })
    } catch (err) {
      setResultado({ tipo: 'error', texto: (err as Error).message })
    } finally {
      setOcupado(null)
    }
  }

  function alternar() {
    if (!ajustes) return
    if (!ajustes.activa) {
      // Sin llave la IA no podría responder: se avisa antes de encenderla
      if (conexion && !conexion.configurada) return setResultado({ tipo: 'error', texto: textos.encenderSinLlave })
      if (!instrucciones.trim()) return setResultado({ tipo: 'error', texto: textos.sinInstrucciones })
      if (!window.confirm(textos.confirmarEncender)) return
    }
    guardar(!ajustes.activa, 'estado')
  }

  function alGuardar(evento: FormEvent) {
    evento.preventDefault()
    if (ajustes) guardar(ajustes.activa, 'guardar')
  }

  return (
    <>
      <EncabezadoPagina titulo={textos.titulo} descripcion={textos.descripcion} />

      <div className="space-y-4">
        {resultado && <Aviso tipo={resultado.tipo}>{resultado.texto}</Aviso>}
        {conexion && !conexion.configurada && <Aviso tipo="error">{textos.avisoSinLlave}</Aviso>}
        {ajustes?.activa && ajustes.ultimo_error && (
          <Aviso tipo="error">
            {textos.problema} {ajustes.ultimo_error}
            {ajustes.ultimo_error_en ? ` (${formatearMomento(ajustes.ultimo_error_en)})` : ''}
          </Aviso>
        )}

        {ajustes === null ? (
          <Tarjeta><Esqueleto filas={3} alto="h-12" /></Tarjeta>
        ) : (
          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-5">
            <div className="space-y-4 lg:col-span-3">
              {/* Encendida o apagada */}
              <Tarjeta>
                <h2 className="text-[21px] font-semibold tracking-tight">{textos.tituloEstado}</h2>
                <p className="mt-1 text-[15px] text-tinta-suave" data-ia-activa={ajustes.activa}>
                  {ajustes.activa ? textos.encendida : textos.apagada}
                </p>
                <div className="mt-5">
                  <Boton variante={ajustes.activa ? 'secundario' : 'principal'} onClick={alternar} cargando={ocupado === 'estado'}>
                    {ajustes.activa ? textos.apagar : textos.encender}
                  </Boton>
                </div>
              </Tarjeta>

              {/* Cuándo responde y cuándo pasa el chat a una persona */}
              <Tarjeta>
                <h2 className="text-[21px] font-semibold tracking-tight">{textos.tituloOpciones}</h2>
                <div className="mt-5 space-y-5">
                  <Interruptor
                    etiqueta={textos.soloFueraDeHorario}
                    ayuda={textos.soloFueraDeHorarioAyuda}
                    activo={ajustes.solo_fuera_de_horario}
                    disabled={ocupado !== null}
                    onCambiar={(activo) => cambiarOpcion({ solo_fuera_de_horario: activo })}
                  />
                  <Interruptor
                    etiqueta={textos.traspaso}
                    ayuda={textos.traspasoAyuda}
                    activo={ajustes.traspaso}
                    disabled={ocupado !== null}
                    onCambiar={(activo) => cambiarOpcion({ traspaso: activo })}
                  />
                </div>
              </Tarjeta>

              {/* Lo que la IA sabe del negocio */}
              <Tarjeta>
                <h2 className="text-[21px] font-semibold tracking-tight">{textos.tituloInstrucciones}</h2>
                <p className="mt-1 text-[15px] text-tinta-suave">{textos.ayudaInstrucciones}</p>
                <form onSubmit={alGuardar} className="mt-5 space-y-5">
                  <AreaTexto
                    etiqueta={textos.etiquetaInstrucciones}
                    rows={10}
                    maxLength={8000}
                    value={instrucciones}
                    onChange={(e) => setInstrucciones(e.target.value)}
                    placeholder={textos.ejemploInstrucciones}
                  />
                  <Boton type="submit" cargando={ocupado === 'guardar'} disabled={instrucciones.trim() === ajustes.instrucciones.trim()}>
                    {textos.guardar}
                  </Boton>
                </form>
              </Tarjeta>
            </div>

            <div className="space-y-4 lg:col-span-2">
              {/* Conexión con la IA: ¿está la llave? y cómo conectarla */}
              <Tarjeta>
                <h2 className="text-[21px] font-semibold tracking-tight">{textos.tituloConexion}</h2>
                <p className="mt-1 text-[15px] text-tinta-suave">{textos.descripcionConexion}</p>
                {conexion === undefined ? (
                  <div className="mt-5"><Esqueleto filas={1} alto="h-10" /></div>
                ) : (
                  <>
                    <dl className="mt-5">
                      <dt className="text-[13px] text-tinta-suave">{textos.etiquetaLlave}</dt>
                      <dd className="mt-1 flex items-start gap-2 text-[15px] font-medium" data-ia-llave={conexion?.configurada ?? 'sin-revisar'}>
                        <span className={`mt-[7px] size-2 shrink-0 rounded-full ${conexion?.configurada ? 'bg-emerald-500' : 'bg-lavado-fuerte'}`} aria-hidden />
                        <span>{conexion === null ? textos.llaveSinRevisar : conexion.configurada ? textos.llaveLista : textos.llaveFalta}</span>
                      </dd>
                      {conexion?.proveedor && (
                        <p className="mt-1 pl-4 text-[13px] leading-relaxed text-tinta-suave">{textos.proveedores[conexion.proveedor]}</p>
                      )}
                    </dl>
                    {!conexion?.configurada && (
                      <>
                        <h3 className="mt-6 text-[15px] font-semibold">{textos.tituloPasos}</h3>
                        <ol className="mt-3 list-decimal space-y-2 pl-5 text-[15px] leading-relaxed text-tinta-suave">
                          {textos.pasos.map((paso) => (
                            <li key={paso}>{paso}</li>
                          ))}
                        </ol>
                        <div className="mt-5">
                          <Boton variante="secundario" tamano="chico" onClick={revisarConexion}>{textos.revisar}</Boton>
                        </div>
                      </>
                    )}
                  </>
                )}
              </Tarjeta>

              {/* Cómo funciona */}
              <Tarjeta>
                <h2 className="text-[21px] font-semibold tracking-tight">{textos.tituloComo}</h2>
                <ul className="mt-4 space-y-3 text-[15px] leading-relaxed text-tinta-suave">
                  {textos.como.map((linea) => (
                    <li key={linea}>{linea}</li>
                  ))}
                </ul>
              </Tarjeta>
            </div>
          </div>
        )}
      </div>
    </>
  )
}
