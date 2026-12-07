import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Aviso } from '../components/Aviso'
import { Boton } from '../components/Boton'
import { Campo } from '../components/Campo'
import { EncabezadoPagina } from '../components/EncabezadoPagina'
import { EstadoVacio, Esqueleto } from '../components/EstadoVacio'
import { IconoMas, IconoMegafono } from '../components/Iconos'
import { Modal } from '../components/Modal'
import { RequierePermiso } from '../components/Rutas'
import { Selector } from '../components/Selector'
import { Tarjeta } from '../components/Tarjeta'
import { config } from '../config'
import {
  actualizarCampana, borrarCampana, crearCampana, enviarCampana, listarCampanas, listarCanales, listarEtiquetas, listarPlantillas,
  sincronizarPlantillas, textoDePlantilla,
} from '../lib/crm'
import { formatearMomento } from '../lib/formato'
import { useNegocio } from '../lib/negocio'
import type { Campana, Canal, Etiqueta, Plantilla } from '../lib/tipos'

const textos = config.textos.campanas

/**
 * Campañas: enviar una plantilla de WhatsApp aprobada a muchos contactos.
 * También muestra las plantillas de los números conectados.
 */
export function Campanas() {
  return (
    <RequierePermiso permiso="campanas.gestionar">
      <ContenidoCampanas />
    </RequierePermiso>
  )
}

function ContenidoCampanas() {
  const { negocio } = useNegocio()
  const [campanas, setCampanas] = useState<Campana[] | null>(null)
  const [plantillas, setPlantillas] = useState<Plantilla[] | null>(null)
  const [canales, setCanales] = useState<Canal[]>([])
  const [etiquetas, setEtiquetas] = useState<Etiqueta[]>([])
  const [creando, setCreando] = useState(false)
  const [ocupada, setOcupada] = useState<number | null>(null)
  const [trayendo, setTrayendo] = useState(false)
  const [resultado, setResultado] = useState<{ tipo: 'exito' | 'error'; texto: string } | null>(null)

  const cargar = useCallback(async () => {
    try {
      const [k, p, c, e] = await Promise.all([
        listarCampanas(negocio.id), listarPlantillas(negocio.id), listarCanales(negocio.id), listarEtiquetas(negocio.id),
      ])
      setCampanas(k)
      setPlantillas(p)
      setCanales(c.filter((canal) => canal.plataforma === 'whatsapp'))
      setEtiquetas(e)
    } catch {
      setResultado({ tipo: 'error', texto: 'No se pudieron cargar las campañas. Revisa tu conexión.' })
    }
  }, [negocio.id])

  useEffect(() => {
    setCampanas(null)
    setPlantillas(null)
    cargar()
  }, [cargar])

  const enviables = useMemo(() => (plantillas ?? []).filter((p) => p.estado === 'APPROVED' && p.compatible), [plantillas])
  const nombreCanal = (id: number) => canales.find((c) => c.id === id)?.nombre ?? 'WhatsApp'

  /** Ejecuta una acción sobre una campaña y vuelve a leer la lista. */
  async function hacer(campana: Campana, accion: () => Promise<unknown>) {
    setResultado(null)
    setOcupada(campana.id)
    try {
      await accion()
    } catch (err) {
      setResultado({ tipo: 'error', texto: (err as Error).message })
    } finally {
      await cargar()
      setOcupada(null)
    }
  }

  function enviar(campana: Campana) {
    if (!window.confirm(textos.confirmarEnviar.replace('{total}', String(campana.total)))) return
    hacer(campana, () => enviarCampana(campana.id))
  }

  async function traer() {
    setResultado(null)
    setTrayendo(true)
    try {
      const { canales: numeros } = await sincronizarPlantillas(negocio.id)
      await cargar()
      setResultado(numeros === 0 ? { tipo: 'error', texto: textos.sinNumero } : { tipo: 'exito', texto: textos.plantillasTraidas })
    } catch (err) {
      setResultado({ tipo: 'error', texto: (err as Error).message })
    } finally {
      setTrayendo(false)
    }
  }

  const botonNueva = (
    <Boton onClick={() => setCreando(true)} disabled={enviables.length === 0}>
      <IconoMas className="size-4" />
      {textos.nueva}
    </Boton>
  )

  return (
    <>
      <EncabezadoPagina titulo={textos.titulo} descripcion={textos.descripcion} acciones={botonNueva} />

      <div className="space-y-4">
        {resultado && <Aviso tipo={resultado.tipo}>{resultado.texto}</Aviso>}

        {/* Campañas */}
        <Tarjeta>
          {campanas === null ? (
            <Esqueleto filas={3} alto="h-16" />
          ) : campanas.length === 0 ? (
            <EstadoVacio Icono={IconoMegafono} titulo={textos.vacio} texto={textos.vacioTexto} accion={botonNueva} />
          ) : (
            <ul className="-my-1 divide-y divide-linea">
              {campanas.map((k) => (
                <li key={k.id} className="flex flex-col gap-3 py-4 lg:flex-row lg:items-center lg:justify-between" data-campana={k.estado}>
                  <div className="min-w-0">
                    <p className="text-[15px] font-medium">
                      {k.nombre}
                      <span className={`ml-2 rounded-full px-2 py-0.5 text-xs font-medium ${k.estado === 'enviada' ? 'bg-primario/10 text-primario' : 'bg-lavado text-tinta'}`}>
                        {textos.estados[k.estado]}
                      </span>
                    </p>
                    <p className="mt-0.5 text-[13px] leading-relaxed break-words text-tinta-suave">{k.texto}</p>
                    <p className="cifras mt-1 text-[13px] text-tinta-suave">
                      {nombreCanal(k.canal_id)}, {k.total} {textos.destinatarios}
                      {k.enviada_en ? `, ${formatearMomento(k.enviada_en)}` : ''}
                    </p>
                    {k.estado !== 'borrador' && (
                      <p className="cifras mt-1 text-[13px] text-tinta-suave">
                        {textos.columnas.entregados}: {k.entregados + k.leidos}, {textos.columnas.leidos}: {k.leidos}, {textos.columnas.fallidos}: {k.fallidos}
                      </p>
                    )}
                    {k.error && <p className="mt-1 text-[13px] text-red-700">{k.error}</p>}
                  </div>
                  <div className="flex shrink-0 gap-2">
                    {k.estado === 'borrador' ? (
                      <>
                        <Boton tamano="chico" onClick={() => enviar(k)} cargando={ocupada === k.id}>
                          {textos.enviar}
                        </Boton>
                        <Boton
                          variante="secundario" tamano="chico" disabled={ocupada === k.id} aria-label={`${textos.borrar} ${k.nombre}`}
                          onClick={() => window.confirm(textos.confirmarBorrar) && hacer(k, () => borrarCampana(k.id))}
                        >
                          {textos.borrar}
                        </Boton>
                      </>
                    ) : (
                      k.zernio_broadcast_id && (
                        <Boton variante="secundario" tamano="chico" onClick={() => hacer(k, () => actualizarCampana(k.id))} cargando={ocupada === k.id}>
                          {textos.actualizar}
                        </Boton>
                      )
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Tarjeta>

        {/* Plantillas de los números conectados */}
        <Tarjeta
          titulo={textos.tituloPlantillas}
          descripcion={textos.textoPlantillas}
          acciones={
            <Boton variante="secundario" onClick={traer} cargando={trayendo}>
              {textos.traer}
            </Boton>
          }
        >
          {plantillas === null ? (
            <Esqueleto filas={2} alto="h-12" />
          ) : plantillas.length === 0 ? (
            <p className="text-[15px] text-tinta-suave">{textos.sinPlantillas}</p>
          ) : (
            <ul className="-my-1 divide-y divide-linea">
              {plantillas.map((p) => (
                <li key={p.id} className="py-3.5">
                  <p className="text-[15px] font-medium">
                    {p.nombre.replaceAll('_', ' ')}
                    <span className="ml-2 text-[13px] font-normal text-tinta-suave">
                      {textos.estadosPlantilla[p.estado] ?? p.estado}, {nombreCanal(p.canal_id)}
                    </span>
                  </p>
                  <p className="mt-0.5 text-[13px] leading-relaxed break-words whitespace-pre-line text-tinta-suave">{p.cuerpo}</p>
                  {!p.compatible && <p className="mt-1 text-[13px] text-tinta-suave italic">{textos.noCompatible}</p>}
                </li>
              ))}
            </ul>
          )}
        </Tarjeta>

        <Aviso tipo="info">{textos.avisoCosto}</Aviso>
      </div>

      {creando && (
        <FormularioCampana
          plantillas={enviables}
          etiquetas={etiquetas}
          nombreCanal={nombreCanal}
          onCerrar={() => setCreando(false)}
          onCreada={() => {
            setCreando(false)
            cargar()
          }}
        />
      )}
    </>
  )
}

type PropsFormulario = {
  plantillas: Plantilla[]
  etiquetas: Etiqueta[]
  nombreCanal: (id: number) => string
  onCerrar: () => void
  onCreada: () => void
}

/** Crea la campaña en borrador: después se revisa a cuántas personas llega y se envía. */
function FormularioCampana({ plantillas, etiquetas, nombreCanal, onCerrar, onCreada }: PropsFormulario) {
  const { negocio } = useNegocio()
  const [nombre, setNombre] = useState('')
  const [plantilla, setPlantilla] = useState<Plantilla>(plantillas[0])
  const [variables, setVariables] = useState<string[]>(() => Array.from({ length: plantillas[0].variables }, () => ''))
  const [etiqueta, setEtiqueta] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')

  function elegir(id: string) {
    const p = plantillas.find((x) => String(x.id) === id) ?? plantillas[0]
    setPlantilla(p)
    setVariables(Array.from({ length: p.variables }, () => ''))
  }

  async function guardar(e: FormEvent) {
    e.preventDefault()
    if (!nombre.trim()) return setError('Escribe un nombre para la campaña.')
    if (variables.some((v) => !v.trim())) return setError('Completa todos los datos de la plantilla.')
    setError('')
    setGuardando(true)
    try {
      await crearCampana(negocio.id, nombre, plantilla.id, variables, etiqueta ? Number(etiqueta) : null)
      onCreada()
    } catch (err) {
      setError((err as Error).message)
      setGuardando(false)
    }
  }

  return (
    <Modal titulo={textos.nueva} onCerrar={onCerrar}>
      <form onSubmit={guardar} className="space-y-4" noValidate>
        {error && <Aviso tipo="error">{error}</Aviso>}
        <Campo etiqueta={textos.campoNombre} value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={120} autoFocus placeholder="Ej: Promoción de diciembre" />
        <Selector
          etiqueta={textos.campoPlantilla}
          value={String(plantilla.id)}
          onChange={(e) => elegir(e.target.value)}
          opciones={plantillas.map((p) => ({ valor: String(p.id), texto: `${p.nombre.replaceAll('_', ' ')} (${nombreCanal(p.canal_id)})` }))}
        />
        {variables.map((valor, i) => (
          <Campo
            key={i}
            etiqueta={`${config.textos.chat.datoPlantilla} ${i + 1}`}
            ayuda={i === 0 ? textos.ayudaDatos : undefined}
            value={valor}
            maxLength={300}
            onChange={(e) => setVariables((lista) => lista.map((v, j) => (j === i ? e.target.value : v)))}
          />
        ))}
        <div>
          <p className="mb-2 text-[13px] font-medium text-tinta-suave">{config.textos.chat.vistaPrevia}</p>
          <p className="rounded-2xl bg-lienzo px-4 py-3 text-[15px] leading-relaxed break-words whitespace-pre-wrap">{textoDePlantilla(plantilla.cuerpo, variables)}</p>
        </div>
        <Selector
          etiqueta={textos.campoEtiqueta}
          value={etiqueta}
          onChange={(e) => setEtiqueta(e.target.value)}
          opciones={[{ valor: '', texto: textos.todos }, ...etiquetas.map((e) => ({ valor: String(e.id), texto: `Con la etiqueta ${e.nombre}` }))]}
        />
        <div className="flex justify-end gap-2 pt-2">
          <Boton type="button" variante="secundario" onClick={onCerrar}>
            Cancelar
          </Boton>
          <Boton type="submit" cargando={guardando}>
            {textos.crear}
          </Boton>
        </div>
      </form>
    </Modal>
  )
}
