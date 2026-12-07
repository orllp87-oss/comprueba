import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Aviso } from '../components/Aviso'
import { Boton } from '../components/Boton'
import { Campo } from '../components/Campo'
import { EncabezadoPagina } from '../components/EncabezadoPagina'
import { Esqueleto } from '../components/EstadoVacio'
import { Interruptor } from '../components/Interruptor'
import { RequierePermiso } from '../components/Rutas'
import { Selector } from '../components/Selector'
import { Tarjeta } from '../components/Tarjeta'
import { config } from '../config'
import { useBandeja } from '../lib/bandeja'
import { borrarEtiqueta, guardarAjustesAtencion, guardarEtiqueta, leerAjustesAtencion, zonaDelNavegador } from '../lib/crm'
import { useNegocio } from '../lib/negocio'
import type { AjustesAtencion, Etiqueta } from '../lib/tipos'

const textos = config.textos.atencion

/** Zonas horarias más comunes (además de la del navegador). */
const ZONAS = [
  'America/Mexico_City', 'America/Bogota', 'America/Guayaquil', 'America/Lima', 'America/Santiago',
  'America/Argentina/Buenos_Aires', 'America/Caracas', 'America/New_York', 'Europe/Madrid',
]

/**
 * Atención: horario del negocio, reparto automático de las conversaciones
 * nuevas, recordatorios de seguimiento y etiquetas. Solo el Dueño.
 */
export function Atencion() {
  return (
    <RequierePermiso permiso="negocio.editar">
      <ContenidoAtencion />
    </RequierePermiso>
  )
}

function ContenidoAtencion() {
  const { negocio } = useNegocio()
  const [ajustes, setAjustes] = useState<AjustesAtencion | null>(null)
  const [guardando, setGuardando] = useState(false)
  const [resultado, setResultado] = useState<{ tipo: 'exito' | 'error'; texto: string } | null>(null)

  const cargar = useCallback(() => {
    leerAjustesAtencion(negocio.id)
      .then(setAjustes)
      .catch(() => setResultado({ tipo: 'error', texto: 'No se pudieron cargar los ajustes. Revisa tu conexión.' }))
  }, [negocio.id])

  useEffect(() => {
    setAjustes(null)
    cargar()
  }, [cargar])

  const cambiar = (cambio: Partial<AjustesAtencion>) => setAjustes((actual) => (actual ? { ...actual, ...cambio } : actual))

  async function guardar(e: FormEvent) {
    e.preventDefault()
    if (!ajustes) return
    if (ajustes.usar_horario && ajustes.dias.length === 0) return setResultado({ tipo: 'error', texto: 'Elige al menos un día de atención.' })
    setResultado(null)
    setGuardando(true)
    try {
      await guardarAjustesAtencion(negocio.id, ajustes)
      setResultado({ tipo: 'exito', texto: textos.guardado })
    } catch (err) {
      setResultado({ tipo: 'error', texto: (err as Error).message })
    } finally {
      setGuardando(false)
    }
  }

  const claseHora =
    'block h-12 w-full rounded-control bg-lienzo px-4 text-[15px] transition focus:bg-white focus:ring-2 focus:ring-primario focus:outline-none'

  return (
    <>
      <EncabezadoPagina titulo={textos.titulo} descripcion={textos.descripcion} />

      <div className="space-y-4">
        {resultado && <Aviso tipo={resultado.tipo}>{resultado.texto}</Aviso>}

        {ajustes === null ? (
          <Tarjeta><Esqueleto filas={4} alto="h-12" /></Tarjeta>
        ) : (
          <form onSubmit={guardar} className="space-y-4" noValidate>
            <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
              {/* Horario */}
              <Tarjeta titulo={textos.tituloHorario} descripcion={textos.textoHorario}>
                <div className="space-y-5">
                  <Interruptor etiqueta={textos.usarHorario} activo={ajustes.usar_horario} onCambiar={(activo) => cambiar({ usar_horario: activo })} />
                  {ajustes.usar_horario && (
                    <>
                      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Días de atención">
                        {textos.dias.map((dia, i) => {
                          const numero = i + 1
                          const elegido = ajustes.dias.includes(numero)
                          return (
                            <button
                              key={dia}
                              type="button"
                              aria-pressed={elegido}
                              onClick={() => cambiar({ dias: elegido ? ajustes.dias.filter((d) => d !== numero) : [...ajustes.dias, numero] })}
                              className={`h-9 rounded-full px-3.5 text-[13px] font-medium transition ${
                                elegido ? 'bg-primario text-primario-texto' : 'bg-lavado text-tinta hover:bg-lavado-fuerte'
                              }`}
                            >
                              {dia}
                            </button>
                          )
                        })}
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <label className="block">
                          <span className="mb-2 block text-[13px] font-medium text-tinta-suave">{textos.abre}</span>
                          <input type="time" value={ajustes.abre} onChange={(e) => cambiar({ abre: e.target.value })} className={claseHora} required />
                        </label>
                        <label className="block">
                          <span className="mb-2 block text-[13px] font-medium text-tinta-suave">{textos.cierra}</span>
                          <input type="time" value={ajustes.cierra} onChange={(e) => cambiar({ cierra: e.target.value })} className={claseHora} required />
                        </label>
                      </div>
                      <Selector
                        etiqueta={textos.zona}
                        value={ajustes.zona}
                        onChange={(e) => cambiar({ zona: e.target.value })}
                        opciones={[...new Set([ajustes.zona, zonaDelNavegador(), ...ZONAS])].map((z) => ({ valor: z, texto: z.replaceAll('_', ' ') }))}
                      />
                    </>
                  )}
                </div>
              </Tarjeta>

              <div className="space-y-4">
                {/* Reparto */}
                <Tarjeta titulo={textos.tituloReparto}>
                  <Interruptor
                    etiqueta={textos.reparto}
                    ayuda={textos.repartoAyuda}
                    activo={ajustes.asignacion_automatica}
                    onCambiar={(activo) => cambiar({ asignacion_automatica: activo })}
                  />
                </Tarjeta>

                {/* Recordatorios */}
                <Tarjeta titulo={textos.tituloRecordatorios}>
                  <div className="space-y-5">
                    <Interruptor
                      etiqueta={textos.recordarOportunidades}
                      activo={ajustes.recordar_oportunidades}
                      onCambiar={(activo) => cambiar({ recordar_oportunidades: activo })}
                    />
                    <Selector
                      etiqueta={textos.horasSinRespuesta}
                      value={String(ajustes.horas_sin_respuesta)}
                      onChange={(e) => cambiar({ horas_sin_respuesta: Number(e.target.value) })}
                      opciones={Object.entries(textos.horasOpciones).map(([valor, texto]) => ({ valor, texto }))}
                    />
                  </div>
                </Tarjeta>
              </div>
            </div>

            <Boton type="submit" cargando={guardando}>
              {textos.guardar}
            </Boton>
          </form>
        )}

        <TarjetaEtiquetas />
      </div>
    </>
  )
}

/** Crear, renombrar y borrar las etiquetas del negocio. */
function TarjetaEtiquetas() {
  const { negocio } = useNegocio()
  const { etiquetas, recargarEtiquetas, recargar } = useBandeja()
  const [nombre, setNombre] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState('')

  async function hacer(accion: () => Promise<void>) {
    setError('')
    setOcupado(true)
    try {
      await accion()
      recargarEtiquetas()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setOcupado(false)
    }
  }

  function agregar(e: FormEvent) {
    e.preventDefault()
    if (!nombre.trim()) return
    hacer(async () => {
      await guardarEtiqueta(negocio.id, null, nombre)
      setNombre('')
    })
  }

  function borrar(etiqueta: Etiqueta) {
    if (!window.confirm(textos.confirmarBorrar)) return
    hacer(async () => {
      await borrarEtiqueta(etiqueta.id)
      // Las conversaciones que la tenían se vuelven a leer sin ella
      await recargar()
    })
  }

  return (
    <Tarjeta titulo={textos.tituloEtiquetas} descripcion={textos.textoEtiquetas}>
      <div className="space-y-4">
        {error && <Aviso tipo="error">{error}</Aviso>}
        <form onSubmit={agregar} className="flex items-end gap-2">
          <Campo className="min-w-0 flex-1" etiqueta={textos.nuevaEtiqueta} value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={40} placeholder="Ej: Interesado" />
          <Boton type="submit" tamano="grande" disabled={ocupado || !nombre.trim()}>
            {textos.agregar}
          </Boton>
        </form>
        {etiquetas.length === 0 ? (
          <p className="text-[15px] text-tinta-suave">{textos.sinEtiquetas}</p>
        ) : (
          <ul className="flex flex-wrap gap-2" aria-label={textos.tituloEtiquetas}>
            {etiquetas.map((e) => (
              <li key={e.id} className="inline-flex h-9 items-center gap-1 rounded-full bg-lavado pr-1 pl-3.5 text-[13px] font-medium">
                {e.nombre}
                <button
                  type="button"
                  onClick={() => borrar(e)}
                  disabled={ocupado}
                  aria-label={`Borrar la etiqueta ${e.nombre}`}
                  className="flex size-7 items-center justify-center rounded-full text-tinta-suave transition hover:bg-white disabled:opacity-50"
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Tarjeta>
  )
}
