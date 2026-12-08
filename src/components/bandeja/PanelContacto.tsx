import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router'
import { config } from '../../config'
import { useAuth } from '../../lib/auth'
import { useBandeja } from '../../lib/bandeja'
import {
  asignarConversacion, cerrarConversacion, etiquetarConversacion, identidadesDeContacto, leerContacto, oportunidadesAbiertas,
  reabrirConversacion, tomarConversacion,
} from '../../lib/crm'
import { formatearFecha, formatearMoneda } from '../../lib/formato'
import { useNegocio } from '../../lib/negocio'
import type { Contacto, Conversacion, Identidad, Oportunidad } from '../../lib/tipos'
import { ActividadExterna } from '../ActividadExterna'
import { Aviso } from '../Aviso'
import { Boton } from '../Boton'
import { Esqueleto } from '../EstadoVacio'
import { FormularioContacto } from '../FormularioContacto'
import { FormularioOportunidad } from '../FormularioOportunidad'
import { IconoCanal } from '../Iconos'
import { Modal } from '../Modal'
import { Selector } from '../Selector'

type Props = { conversacion: Conversacion }

const textos = config.textos.panelContacto

/** Cómo se muestra la identidad de un contacto en cada canal. */
export function textoIdentidad(i: Identidad) {
  if (i.plataforma === 'whatsapp') return /^\d+$/.test(i.id_en_plataforma) ? `+${i.id_en_plataforma}` : i.id_en_plataforma
  return i.usuario ?? `Perfil de ${config.textos.canalesNombres[i.plataforma]}`
}

/**
 * Panel lateral del chat: datos del contacto, agente asignado,
 * oportunidad abierta y cerrar o reabrir la conversación.
 */
export function PanelContacto({ conversacion }: Props) {
  const { usuario } = useAuth()
  const { puede } = useNegocio()
  const { agentes, nombreAgente, actualizar, etiquetas } = useBandeja()
  const [contacto, setContacto] = useState<Contacto | null>(null)
  const [identidades, setIdentidades] = useState<Identidad[]>([])
  const [oportunidades, setOportunidades] = useState<Oportunidad[] | null>(null)
  const [editando, setEditando] = useState(false)
  const [creando, setCreando] = useState(false)
  const [editandoOportunidad, setEditandoOportunidad] = useState<Oportunidad | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState('')

  const esDueno = puede('conversaciones.todas')
  const esMia = conversacion.agente_id === usuario?.id
  const contactoId = conversacion.contacto_id

  const cargar = useCallback(() => {
    leerContacto(contactoId).then(setContacto).catch(() => setContacto(null))
    identidadesDeContacto(contactoId).then(setIdentidades).catch(() => setIdentidades([]))
    oportunidadesAbiertas(contactoId).then(setOportunidades).catch(() => setOportunidades([]))
  }, [contactoId])

  useEffect(() => {
    setContacto(null)
    setOportunidades(null)
    setError('')
    cargar()
  }, [cargar])

  /** Ejecuta una acción de la conversación y actualiza la bandeja. */
  async function hacer(accion: () => Promise<void>) {
    setOcupado(true)
    setError('')
    try {
      await accion()
      await actualizar(conversacion.id)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setOcupado(false)
    }
  }

  const titulo = 'text-[13px] font-medium text-tinta-suave'

  return (
    <div className="space-y-7">
      {error && <Aviso tipo="error">{error}</Aviso>}

      {/* Datos del contacto */}
      <section>
        <div className="flex items-center justify-between gap-2">
          <h3 className={titulo}>{textos.contacto}</h3>
          {contacto && (
            <button type="button" onClick={() => setEditando(true)} className="text-[13px] font-medium text-primario hover:underline">
              {textos.editar}
            </button>
          )}
        </div>
        {!contacto ? (
          <div className="mt-3">
            <Esqueleto filas={2} alto="h-8" />
          </div>
        ) : (
          <div className="mt-2 space-y-1">
            <p className="text-[17px] font-semibold tracking-tight break-words">{contacto.nombre}</p>
            {contacto.telefono && <p className="cifras text-[15px] text-tinta-suave">{contacto.telefono}</p>}
            {contacto.email && <p className="text-[15px] break-all text-tinta-suave">{contacto.email}</p>}
            {contacto.notas && <p className="pt-1 text-[13px] leading-relaxed whitespace-pre-line text-tinta-suave">{contacto.notas}</p>}
            <ul className="space-y-1.5 pt-2">
              {identidades.map((i) => (
                <li key={i.id} className="flex items-center gap-2 text-[13px] text-tinta-suave">
                  <IconoCanal plataforma={i.plataforma} className="size-6" />
                  <span className="truncate">{textoIdentidad(i)}</span>
                </li>
              ))}
            </ul>
            <Link to={`/contactos/${contacto.id}`} className="inline-block pt-2 text-[13px] font-medium text-primario hover:underline">
              {textos.verFicha}
            </Link>
          </div>
        )}
      </section>

      {/* Etiquetas: se pulsan para ponerlas o quitarlas */}
      <section>
        <h3 className={titulo}>{textos.etiquetas}</h3>
        {etiquetas.length === 0 ? (
          <p className="mt-2 text-[13px] leading-relaxed text-tinta-suave">{textos.sinEtiquetas}</p>
        ) : (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {etiquetas.map((e) => {
              const puesta = Boolean(conversacion.etiquetas?.some((x) => x.etiqueta_id === e.id))
              return (
                <button
                  key={e.id}
                  type="button"
                  aria-pressed={puesta}
                  disabled={ocupado}
                  onClick={() => hacer(() => etiquetarConversacion(conversacion.id, e.id, !puesta))}
                  className={`h-8 rounded-full px-3 text-[13px] font-medium transition disabled:opacity-50 ${
                    puesta ? 'bg-primario text-primario-texto' : 'bg-lavado text-tinta hover:bg-lavado-fuerte'
                  }`}
                >
                  {e.nombre}
                </button>
              )
            })}
          </div>
        )}
      </section>

      {/* Agente asignado */}
      <section>
        <h3 className={titulo}>{textos.asignacion}</h3>
        <div className="mt-2">
          {esDueno ? (
            // El Dueño asigna o reasigna a cualquier persona activa del equipo
            <Selector
              aria-label={textos.asignacion}
              value={conversacion.agente_id ?? ''}
              disabled={ocupado}
              onChange={(e) => hacer(() => asignarConversacion(conversacion.id, e.target.value || null))}
              opciones={[
                { valor: '', texto: config.textos.bandeja.sinAsignar },
                ...agentes
                  .filter((a) => a.activo || a.usuario_id === conversacion.agente_id)
                  .map((a) => ({ valor: a.usuario_id, texto: a.nombre })),
              ]}
            />
          ) : (
            <>
              <p className="text-[15px] font-medium">{nombreAgente(conversacion.agente_id)}</p>
              {/* El Agente solo puede tomar una conversación sin asignar */}
              {conversacion.agente_id === null && (
                <Boton variante="secundario" tamano="chico" className="mt-3" cargando={ocupado} onClick={() => hacer(() => tomarConversacion(conversacion.id))}>
                  {textos.tomar}
                </Boton>
              )}
            </>
          )}
        </div>
      </section>

      {/* Lo que otras apps avisaron de este contacto (citas, ventas...). Solo aparece si hay algo. */}
      <ActividadExterna contactoId={contactoId} titulo={textos.actividad} />

      {/* Oportunidad abierta */}
      <section>
        <h3 className={titulo}>{textos.oportunidades}</h3>
        <div className="mt-2 space-y-3">
          {oportunidades === null ? (
            <Esqueleto filas={1} alto="h-10" />
          ) : oportunidades.length === 0 ? (
            <p className="text-[13px] leading-relaxed text-tinta-suave">{textos.sinOportunidad}</p>
          ) : (
            oportunidades.map((o) => (
              <button
                key={o.id}
                type="button"
                onClick={() => setEditandoOportunidad(o)}
                className="block w-full rounded-control bg-lienzo px-4 py-3 text-left transition hover:bg-lavado"
              >
                <span className="block truncate text-[15px] font-medium">{o.titulo}</span>
                <span className="cifras block text-[13px] text-tinta-suave">
                  {config.textos.etapas[o.etapa]}, {formatearMoneda(Number(o.monto_estimado))}
                </span>
                <span className="mt-1 block text-[13px] text-tinta-suave">
                  {config.textos.oportunidades.proximaAccion}: {o.proxima_accion}
                  {o.fecha_proxima_accion ? ` (${formatearFecha(`${o.fecha_proxima_accion}T12:00:00`)})` : ''}
                </span>
              </button>
            ))
          )}
          <Boton variante="secundario" tamano="chico" onClick={() => setCreando(true)}>
            {textos.crearOportunidad}
          </Boton>
        </div>
      </section>

      {/* Cerrar o reabrir (el Agente, solo las suyas) */}
      {(esDueno || esMia) && (
        <section>
          {conversacion.estado === 'abierta' ? (
            <Boton variante="secundario" className="w-full" cargando={ocupado} onClick={() => hacer(() => cerrarConversacion(conversacion.id))}>
              {textos.cerrar}
            </Boton>
          ) : (
            <Boton variante="secundario" className="w-full" cargando={ocupado} onClick={() => hacer(() => reabrirConversacion(conversacion.id))}>
              {textos.reabrir}
            </Boton>
          )}
        </section>
      )}

      {editando && contacto && (
        <Modal titulo="Editar contacto" onCerrar={() => setEditando(false)}>
          <FormularioContacto
            contacto={contacto}
            onCancelar={() => setEditando(false)}
            onGuardado={(guardado) => {
              setContacto(guardado)
              setEditando(false)
              actualizar(conversacion.id)
            }}
          />
        </Modal>
      )}

      {creando && (
        <FormularioOportunidad
          contactoId={contactoId}
          conversacionId={conversacion.id}
          nombreContacto={contacto?.nombre}
          onCerrar={() => setCreando(false)}
          onGuardada={() => {
            setCreando(false)
            cargar()
          }}
        />
      )}

      {editandoOportunidad && (
        <FormularioOportunidad
          oportunidad={editandoOportunidad}
          nombreContacto={contacto?.nombre}
          onCerrar={() => setEditandoOportunidad(null)}
          onGuardada={() => {
            setEditandoOportunidad(null)
            cargar()
          }}
        />
      )}
    </div>
  )
}
