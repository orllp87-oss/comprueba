import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { AreaTexto } from '../components/AreaTexto'
import { Aviso } from '../components/Aviso'
import { Boton } from '../components/Boton'
import { EncabezadoPagina } from '../components/EncabezadoPagina'
import { Esqueleto } from '../components/EstadoVacio'
import { RequierePermiso } from '../components/Rutas'
import { GuiaIA } from '../components/GuiaIA'
import { Interruptor } from '../components/Interruptor'
import { Tarjeta } from '../components/Tarjeta'
import { config } from '../config'
import { guardarAjustesIA, leerAjustesIA, estadoIA } from '../lib/crm'
import { formatearMomento } from '../lib/formato'
import { useNegocio } from '../lib/negocio'
import type { AjustesIA } from '../lib/tipos'

/**
 * Asistente IA: la IA que responde sola a los clientes.
 *  - El Dueño la enciende o la apaga y le escribe qué debe saber del negocio.
 *  - La respuesta la genera y la envía el servidor (supabase/functions):
 *    la llave de la IA nunca llega al navegador.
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
  const [resultado, setResultado] = useState<{ tipo: 'exito' | 'error'; texto: string } | null>(null)
  /** ¿Hay una llave de IA guardada en Supabase? (null = todavía no se sabe) */
  const [hayLlave, setHayLlave] = useState<boolean | null>(null)

  useEffect(() => {
    estadoIA().then((e) => setHayLlave(e.llave_configurada)).catch(() => setHayLlave(null))
  }, [])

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
        {/* Sin llave la IA no puede responder: se avisa arriba y los pasos están al final de la pantalla */}
        {hayLlave === false && <Aviso tipo="error">{config.textos.guiaIA.faltaLlave}</Aviso>}
        {resultado && <Aviso tipo={resultado.tipo}>{resultado.texto}</Aviso>}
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

            {/* Cómo funciona */}
            <Tarjeta className="lg:col-span-2">
              <h2 className="text-[21px] font-semibold tracking-tight">{textos.tituloComo}</h2>
              <ul className="mt-4 space-y-3 text-[15px] leading-relaxed text-tinta-suave">
                {textos.como.map((linea) => (
                  <li key={linea}>{linea}</li>
                ))}
              </ul>
            </Tarjeta>
          </div>
        )}

        {/* Cómo conectar la llave de Anthropic u OpenAI */}
        <GuiaIA enAsistente className="" />
      </div>
    </>
  )
}
