import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router'
import { ActividadExterna } from '../components/ActividadExterna'
import { Aviso } from '../components/Aviso'
import { textoIdentidad } from '../components/bandeja/PanelContacto'
import { EncabezadoPagina } from '../components/EncabezadoPagina'
import { Esqueleto } from '../components/EstadoVacio'
import { FormularioContacto } from '../components/FormularioContacto'
import { FormularioOportunidad } from '../components/FormularioOportunidad'
import { Boton } from '../components/Boton'
import { Campo } from '../components/Campo'
import { IconoAnterior, IconoCanal } from '../components/Iconos'
import { Modal } from '../components/Modal'
import { RequierePermiso } from '../components/Rutas'
import { Tarjeta } from '../components/Tarjeta'
import { config } from '../config'
import { useBandeja } from '../lib/bandeja'
import { leerFichaContacto, listarContactos, unirContactos, type ContactoConCanales, type FichaDeContacto } from '../lib/crm'
import { useNegocio } from '../lib/negocio'
import { formatearFecha, formatearMoneda, formatearMomento } from '../lib/formato'
import type { Contacto, Oportunidad } from '../lib/tipos'

/** Ficha del contacto (PRD 3.3): datos, canales, conversaciones y oportunidades. */
export function FichaContacto() {
  return (
    <RequierePermiso permiso="conversaciones.ver">
      <ContenidoFicha />
    </RequierePermiso>
  )
}

function ContenidoFicha() {
  const textos = config.textos.contactos
  const { id } = useParams()
  const { nombreAgente } = useBandeja()
  const [ficha, setFicha] = useState<FichaDeContacto | null | 'no-existe'>(null)
  const [guardado, setGuardado] = useState(false)
  const [editando, setEditando] = useState<Oportunidad | null>(null)
  const [uniendo, setUniendo] = useState(false)
  const { puede } = useNegocio()

  const cargar = useCallback(() => {
    leerFichaContacto(Number(id))
      .then((f) => setFicha(f ?? 'no-existe'))
      .catch(() => setFicha('no-existe'))
  }, [id])

  useEffect(() => {
    setFicha(null)
    cargar()
  }, [cargar])

  const volver = (
    <Link to="/contactos" className="mb-4 inline-flex items-center gap-1 text-[15px] font-medium text-primario hover:underline">
      <IconoAnterior className="size-4" />
      {textos.titulo}
    </Link>
  )

  if (ficha === 'no-existe') {
    return (
      <>
        {volver}
        <EncabezadoPagina titulo={textos.titulo} />
        <Aviso tipo="info">{textos.noEncontrado}</Aviso>
      </>
    )
  }

  if (!ficha) {
    return (
      <>
        {volver}
        <EncabezadoPagina titulo={textos.titulo} />
        <Tarjeta>
          <Esqueleto filas={4} />
        </Tarjeta>
      </>
    )
  }

  const { contacto, identidades, conversaciones, oportunidades } = ficha

  return (
    <>
      {volver}
      <EncabezadoPagina
        titulo={contacto.nombre}
        descripcion={`Contacto desde el ${formatearFecha(contacto.creado_en)}.`}
        acciones={
          // Solo quien ve todos los contactos (el Dueño) puede unirlos
          puede('conversaciones.todas') && (
            <Boton variante="secundario" onClick={() => setUniendo(true)}>
              {textos.unir}
            </Boton>
          )
        }
      />
      {uniendo && (
        <ModalUnir
          principal={contacto}
          onCerrar={() => setUniendo(false)}
          onUnido={() => {
            setUniendo(false)
            setGuardado(false)
            cargar()
          }}
        />
      )}

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
        <Tarjeta titulo={textos.tituloDatos}>
          {guardado && (
            <div className="mb-4">
              <Aviso tipo="exito">{textos.guardado}</Aviso>
            </div>
          )}
          <FormularioContacto
            key={contacto.id}
            contacto={contacto}
            onGuardado={(nuevo) => {
              setFicha({ ...ficha, contacto: nuevo })
              setGuardado(true)
            }}
          />
        </Tarjeta>

        <Tarjeta titulo={textos.tituloCanales}>
          <ul className="-my-1 divide-y divide-linea">
            {identidades.map((i) => (
              <li key={i.id} className="flex items-center gap-3 py-3">
                <IconoCanal plataforma={i.plataforma} className="size-9" />
                <div className="min-w-0">
                  <p className="text-[15px] font-medium">{config.textos.canalesNombres[i.plataforma]}</p>
                  <p className="cifras truncate text-[13px] text-tinta-suave">{textoIdentidad(i)}</p>
                </div>
              </li>
            ))}
          </ul>
        </Tarjeta>

        <Tarjeta titulo={textos.tituloConversaciones}>
          {conversaciones.length === 0 ? (
            <p className="text-[15px] text-tinta-suave">{textos.sinConversaciones}</p>
          ) : (
            <ul className="-my-1 divide-y divide-linea">
              {conversaciones.map((c) => (
                <li key={c.id}>
                  <Link to={`/conversaciones/${c.id}`} className="-mx-2 flex items-center gap-3 rounded-control px-2 py-3 transition hover:bg-lienzo">
                    <IconoCanal plataforma={c.plataforma} className="size-9" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[15px] font-medium">{c.ultimo_texto ?? 'Sin mensajes'}</p>
                      <p className="truncate text-[13px] text-tinta-suave">
                        {c.estado === 'abierta' ? 'Abierta' : 'Cerrada'}, {nombreAgente(c.agente_id)}
                      </p>
                    </div>
                    {c.ultimo_mensaje_en && <span className="cifras shrink-0 text-xs text-tinta-suave">{formatearMomento(c.ultimo_mensaje_en)}</span>}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Tarjeta>

        <Tarjeta titulo={textos.tituloActividad}>
          <ActividadExterna contactoId={contacto.id} vacio={textos.sinActividad} />
        </Tarjeta>

        <Tarjeta titulo={textos.tituloOportunidades}>
          {oportunidades.length === 0 ? (
            <p className="text-[15px] text-tinta-suave">{textos.sinOportunidades}</p>
          ) : (
            <ul className="-my-1 divide-y divide-linea">
              {oportunidades.map((o) => (
                <li key={o.id}>
                  <button type="button" onClick={() => setEditando(o)} className="-mx-2 flex w-[calc(100%+1rem)] items-center justify-between gap-3 rounded-control px-2 py-3 text-left transition hover:bg-lienzo">
                    <span className="min-w-0">
                      <span className="block truncate text-[15px] font-medium">{o.titulo}</span>
                      <span className="block truncate text-[13px] text-tinta-suave">
                        {config.textos.etapas[o.etapa]}, {nombreAgente(o.agente_id)}
                      </span>
                    </span>
                    <span className="cifras shrink-0 text-[15px] font-semibold">
                      {formatearMoneda(Number(o.etapa === 'ganada' ? o.monto_final : o.monto_estimado))}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Tarjeta>
      </div>

      {editando && (
        <FormularioOportunidad
          oportunidad={editando}
          nombreContacto={contacto.nombre}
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

/** Ventana para elegir el contacto duplicado y unirlo con el que se está viendo. */
function ModalUnir({ principal, onCerrar, onUnido }: { principal: Contacto; onCerrar: () => void; onUnido: () => void }) {
  const textos = config.textos.contactos
  const [contactos, setContactos] = useState<ContactoConCanales[] | null>(null)
  const [busqueda, setBusqueda] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    listarContactos(principal.negocio_id)
      .then((lista) => setContactos(lista.filter((c) => c.id !== principal.id)))
      .catch(() => setError('No se pudieron cargar los contactos. Revisa tu conexión.'))
  }, [principal.id, principal.negocio_id])

  const visibles = useMemo(() => {
    const texto = busqueda.trim().toLowerCase()
    return (contactos ?? [])
      .filter((c) => !texto || [c.nombre, c.telefono, c.email].some((v) => (v ?? '').toLowerCase().includes(texto)))
      .slice(0, 30)
  }, [contactos, busqueda])

  async function unir(duplicado: ContactoConCanales) {
    if (!window.confirm(textos.unirConfirmar.replace('{duplicado}', duplicado.nombre).replace('{principal}', principal.nombre))) return
    setError('')
    setOcupado(true)
    try {
      await unirContactos(principal.id, duplicado.id)
      onUnido()
    } catch (err) {
      setError((err as Error).message)
      setOcupado(false)
    }
  }

  return (
    <Modal titulo={textos.unirTitulo} descripcion={textos.unirAyuda} onCerrar={onCerrar}>
      <div className="space-y-4">
        {error && <Aviso tipo="error">{error}</Aviso>}
        <Campo etiqueta={textos.unirBuscar} type="search" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} autoFocus />
        {contactos === null ? (
          !error && <Esqueleto filas={3} alto="h-12" />
        ) : visibles.length === 0 ? (
          <p className="py-4 text-center text-[15px] text-tinta-suave">{textos.unirSinResultados}</p>
        ) : (
          <ul className="max-h-72 divide-y divide-linea overflow-y-auto">
            {visibles.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="truncate text-[15px] font-medium">{c.nombre}</p>
                  <p className="truncate text-[13px] text-tinta-suave">
                    {[c.telefono, ...c.identidades.map((i) => config.textos.canalesNombres[i.plataforma])].filter(Boolean).join(', ')}
                  </p>
                </div>
                <Boton variante="secundario" tamano="chico" disabled={ocupado} onClick={() => unir(c)} aria-label={`Unir ${c.nombre}`}>
                  Unir
                </Boton>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  )
}
