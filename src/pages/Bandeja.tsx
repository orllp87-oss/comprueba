import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { Aviso } from '../components/Aviso'
import { Chat } from '../components/bandeja/Chat'
import { ListaConversaciones } from '../components/bandeja/ListaConversaciones'
import { PanelContacto } from '../components/bandeja/PanelContacto'
import { EncabezadoPagina } from '../components/EncabezadoPagina'
import { EstadoVacio, Esqueleto } from '../components/EstadoVacio'
import { IconoBandeja, IconoBuscar, IconoSonido, IconoSonidoApagado } from '../components/Iconos'
import { InvitacionesPendientes } from '../components/InvitacionesPendientes'
import { Modal } from '../components/Modal'
import { RequierePermiso } from '../components/Rutas'
import { Selector } from '../components/Selector'
import { config } from '../config'
import { useAuth } from '../lib/auth'
import { useBandeja } from '../lib/bandeja'
import { buscarEnMensajes, leerConversacion } from '../lib/crm'
import { useNegocio } from '../lib/negocio'
import type { Conversacion } from '../lib/tipos'

type Filtro = 'mias' | 'sinAsignar' | 'todas' | 'cerradas'

/**
 * Bandeja unificada (PRD 3.1 y 3.2).
 *  - En computador: lista a la izquierda y chat a la derecha.
 *  - En celular: la lista y el chat son pantallas separadas
 *    (/ muestra la lista, /conversaciones/123 muestra el chat).
 */
export function Bandeja() {
  return (
    <RequierePermiso permiso="conversaciones.ver">
      <ContenidoBandeja />
    </RequierePermiso>
  )
}

function ContenidoBandeja() {
  const textos = config.textos.bandeja
  const params = useParams()
  const navigate = useNavigate()
  const { usuario } = useAuth()
  const { negocio, puede, recargar: recargarNegocio } = useNegocio()
  const { conversaciones, cargando, error, sonido, cambiarSonido, etiquetas } = useBandeja()
  const esDueno = puede('conversaciones.todas')

  const activaId = params.id ? Number(params.id) : null
  const [filtro, setFiltro] = useState<Filtro>(esDueno ? 'todas' : 'mias')
  const [canal, setCanal] = useState('')
  const [etiqueta, setEtiqueta] = useState('')
  const [busqueda, setBusqueda] = useState('')
  const [porTexto, setPorTexto] = useState<Set<number> | null>(null)
  const [verDetalles, setVerDetalles] = useState(false)
  /** Conversación abierta que no está en la lista cargada (por ejemplo, una cerrada antigua). */
  const [aparte, setAparte] = useState<Conversacion | null | 'sin-acceso'>(null)

  // Búsqueda por texto de los mensajes (además del nombre, que se filtra al instante)
  useEffect(() => {
    const texto = busqueda.trim()
    if (texto.length < 2) {
      setPorTexto(null)
      return
    }
    let vigente = true
    const espera = window.setTimeout(() => {
      buscarEnMensajes(negocio.id, texto)
        .then((ids) => vigente && setPorTexto(new Set(ids)))
        .catch(() => vigente && setPorTexto(new Set()))
    }, 300)
    return () => {
      vigente = false
      window.clearTimeout(espera)
    }
  }, [busqueda, negocio.id])

  const visibles = useMemo(() => {
    const texto = busqueda.trim().toLowerCase()
    return conversaciones.filter((c) => {
      if (filtro === 'cerradas' ? c.estado !== 'cerrada' : c.estado !== 'abierta') return false
      if (filtro === 'mias' && c.agente_id !== usuario?.id) return false
      if (filtro === 'sinAsignar' && c.agente_id !== null) return false
      if (canal && c.plataforma !== canal) return false
      if (etiqueta && !c.etiquetas?.some((e) => String(e.etiqueta_id) === etiqueta)) return false
      if (!texto) return true
      return (
        (c.contacto?.nombre ?? '').toLowerCase().includes(texto) ||
        (c.ultimo_texto ?? '').toLowerCase().includes(texto) ||
        Boolean(porTexto?.has(c.id))
      )
    })
  }, [conversaciones, filtro, canal, etiqueta, busqueda, porTexto, usuario?.id])

  const enLista = activaId ? conversaciones.find((c) => c.id === activaId) : undefined

  // Si la conversación abierta no está en la lista, se pide aparte.
  // Si la base de datos no la devuelve, la persona no tiene acceso (o no existe).
  // Al cambiar de conversación se cierra la ventana de detalles
  useEffect(() => setVerDetalles(false), [activaId])

  useEffect(() => {
    if (!activaId || Number.isNaN(activaId)) {
      setAparte(null)
      return
    }
    if (enLista || cargando) return
    let vigente = true
    leerConversacion(activaId)
      .then((c) => vigente && setAparte(c ?? 'sin-acceso'))
      .catch(() => vigente && setAparte('sin-acceso'))
    return () => {
      vigente = false
    }
  }, [activaId, enLista, cargando])

  const activa = enLista ?? (aparte && aparte !== 'sin-acceso' && aparte.id === activaId ? aparte : null)
  const sinAcceso = Boolean(activaId) && !enLista && !cargando && aparte === 'sin-acceso'

  const filtros: Filtro[] = esDueno ? ['todas', 'mias', 'sinAsignar', 'cerradas'] : ['mias', 'sinAsignar', 'cerradas']
  const cuenta = (f: Filtro) =>
    conversaciones.filter((c) =>
      f === 'cerradas' ? false : c.estado === 'abierta' && (f === 'todas' || (f === 'mias' ? c.agente_id === usuario?.id : c.agente_id === null)) && c.no_leidos > 0,
    ).length

  return (
    <>
      {/* En celular, con un chat abierto, el título se esconde para dejarle toda la pantalla */}
      <div className={activaId ? 'hidden lg:block' : ''}>
        <EncabezadoPagina
          titulo={textos.titulo}
          descripcion={textos.descripcion}
          acciones={
            <button
              type="button"
              onClick={() => cambiarSonido(!sonido)}
              aria-pressed={sonido}
              className="inline-flex h-11 shrink-0 items-center gap-2 self-start rounded-full bg-lavado px-5 text-[15px] font-medium transition hover:bg-lavado-fuerte sm:self-auto"
            >
              {sonido ? <IconoSonido className="size-4" /> : <IconoSonidoApagado className="size-4" />}
              {sonido ? textos.sonidoActivo : textos.sonidoApagado}
            </button>
          }
        />

        {/* Invitaciones que recibió esta persona de otros negocios */}
        <div className="mb-6 empty:mb-0">
          <InvitacionesPendientes onAceptada={(id) => recargarNegocio(id)} />
        </div>
      </div>

      {error && (
        <div className="mb-4">
          <Aviso tipo="error">{error}</Aviso>
        </div>
      )}

      <div className="flex gap-4 lg:h-[calc(100dvh-17.5rem)] lg:min-h-[32rem]">
        {/* Lista de conversaciones */}
        <section
          className={`min-w-0 flex-col overflow-hidden rounded-tarjeta bg-white lg:flex lg:w-[21rem] lg:shrink-0 ${activaId ? 'hidden' : 'flex w-full'}`}
          aria-label={textos.titulo}
        >
          <div className="space-y-3 p-4 sm:p-5">
            <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Filtrar conversaciones">
              {filtros.map((f) => {
                const sinLeer = cuenta(f)
                return (
                  <button
                    key={f}
                    type="button"
                    role="tab"
                    aria-selected={filtro === f}
                    onClick={() => setFiltro(f)}
                    className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium transition ${
                      filtro === f ? 'bg-primario text-primario-texto' : 'bg-lavado text-tinta hover:bg-lavado-fuerte'
                    }`}
                  >
                    {textos.filtros[f]}
                    {sinLeer > 0 && <span className="cifras opacity-80">{sinLeer}</span>}
                  </button>
                )
              })}
            </div>
            <label className="relative block">
              <span className="sr-only">{textos.buscar}</span>
              <IconoBuscar className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-tinta-suave" />
              <input
                type="search"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                placeholder={textos.buscar}
                className="block h-11 w-full rounded-control bg-lienzo pr-4 pl-10 text-[15px] transition placeholder:text-tinta-suave/60 focus:bg-white focus:ring-2 focus:ring-primario focus:outline-none"
              />
            </label>
            <Selector
              aria-label="Filtrar por canal"
              tamano="chico"
              value={canal}
              onChange={(e) => setCanal(e.target.value)}
              opciones={[
                { valor: '', texto: textos.todosLosCanales },
                ...Object.entries(config.textos.canalesNombres).map(([valor, texto]) => ({ valor, texto })),
              ]}
            />
            {etiquetas.length > 0 && (
              <Selector
                aria-label="Filtrar por etiqueta"
                tamano="chico"
                value={etiqueta}
                onChange={(e) => setEtiqueta(e.target.value)}
                opciones={[{ valor: '', texto: textos.todasLasEtiquetas }, ...etiquetas.map((e) => ({ valor: String(e.id), texto: e.nombre }))]}
              />
            )}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
            {cargando ? (
              <div className="p-5">
                <Esqueleto filas={5} alto="h-16" />
              </div>
            ) : visibles.length === 0 ? (
              busqueda.trim() ? (
                <p className="px-5 py-10 text-center text-[15px] text-tinta-suave">{textos.sinResultados}</p>
              ) : (
                <EstadoVacio Icono={IconoBandeja} titulo={textos.vacio} texto={textos.vacioTexto} />
              )
            ) : (
              <ListaConversaciones conversaciones={visibles} activaId={activaId} />
            )}
          </div>
        </section>

        {/* Chat */}
        <section
          className={`min-w-0 flex-1 overflow-hidden rounded-tarjeta bg-white lg:block ${
            activaId ? 'block h-[calc(100dvh-7.5rem)] min-h-[26rem] lg:h-auto lg:min-h-0' : 'hidden'
          }`}
          aria-label="Chat"
        >
          {activa ? (
            <Chat key={activa.id} conversacion={activa} onDetalles={() => setVerDetalles(true)} />
          ) : sinAcceso ? (
            <div className="flex h-full items-center justify-center">
              <EstadoVacio
                titulo={textos.sinAcceso}
                texto={textos.sinAccesoTexto}
                accion={
                  <button type="button" onClick={() => navigate('/')} className="inline-flex h-11 items-center rounded-full bg-lavado px-5 text-[15px] font-medium hover:bg-lavado-fuerte">
                    {textos.volver}
                  </button>
                }
              />
            </div>
          ) : activaId ? (
            <div className="p-6">
              <Esqueleto filas={4} alto="h-12" />
            </div>
          ) : (
            <div className="flex h-full items-center justify-center">
              <EstadoVacio Icono={IconoBandeja} titulo={textos.elegir} texto={textos.elegirTexto} />
            </div>
          )}
        </section>

        {/* Panel de detalles: siempre a la vista en pantallas muy anchas */}
        {activa && (
          <section className="hidden w-72 shrink-0 overflow-y-auto rounded-tarjeta bg-white p-6 2xl:block" aria-label={config.textos.panelContacto.titulo}>
            <PanelContacto conversacion={activa} />
          </section>
        )}
      </div>

      {/* Panel de detalles en una ventana (celular y pantallas medianas) */}
      {activa && verDetalles && (
        <Modal titulo={config.textos.panelContacto.titulo} onCerrar={() => setVerDetalles(false)}>
          <PanelContacto conversacion={activa} />
        </Modal>
      )}
    </>
  )
}
