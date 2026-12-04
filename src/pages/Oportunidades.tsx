import { useCallback, useEffect, useState } from 'react'
import { Aviso } from '../components/Aviso'
import { EncabezadoPagina } from '../components/EncabezadoPagina'
import { Esqueleto } from '../components/EstadoVacio'
import { FormularioOportunidad } from '../components/FormularioOportunidad'
import { RequierePermiso } from '../components/Rutas'
import { config } from '../config'
import { useBandeja } from '../lib/bandeja'
import { listarOportunidades } from '../lib/crm'
import { formatearFecha, formatearMoneda } from '../lib/formato'
import { useNegocio } from '../lib/negocio'
import type { Etapa, Oportunidad } from '../lib/tipos'

const ETAPAS: Etapa[] = ['nueva', 'contactado', 'propuesta', 'ganada', 'perdida']

/**
 * Oportunidades (PRD 3.4): tablero con las 5 etapas del embudo.
 * Cada tarjeta muestra el contacto, el monto, el agente y la próxima acción.
 * Al tocar una tarjeta se edita y se cambia de etapa.
 */
export function Oportunidades() {
  return (
    <RequierePermiso permiso="conversaciones.ver">
      <ContenidoOportunidades />
    </RequierePermiso>
  )
}

function ContenidoOportunidades() {
  const textos = config.textos.oportunidades
  const { negocio } = useNegocio()
  const { nombreAgente } = useBandeja()
  const [oportunidades, setOportunidades] = useState<Oportunidad[] | null>(null)
  const [editando, setEditando] = useState<Oportunidad | null>(null)
  const [error, setError] = useState('')

  const cargar = useCallback(() => {
    listarOportunidades(negocio.id)
      .then(setOportunidades)
      .catch(() => setError('No se pudieron cargar las oportunidades. Revisa tu conexión.'))
  }, [negocio.id])

  useEffect(() => {
    setOportunidades(null)
    cargar()
  }, [cargar])

  return (
    <>
      <EncabezadoPagina titulo={textos.titulo} descripcion={textos.descripcion} />
      {error && (
        <div className="mb-6">
          <Aviso tipo="error">{error}</Aviso>
        </div>
      )}
      <div className="mb-4">
        <Aviso tipo="info">{textos.ayudaCrear}</Aviso>
      </div>

      {/* Una columna por etapa. En computador se deslizan de lado; en celular van una debajo de otra. */}
      <div className="-mx-4 overflow-x-auto px-4 sm:-mx-6 sm:px-6 lg:mx-0 lg:px-0">
        <div className="flex flex-col gap-4 lg:w-max lg:flex-row lg:items-start">
          {ETAPAS.map((etapa) => {
            const deLaEtapa = (oportunidades ?? []).filter((o) => o.etapa === etapa)
            const total = deLaEtapa.reduce((suma, o) => suma + Number(etapa === 'ganada' ? o.monto_final : o.monto_estimado), 0)
            return (
              <section key={etapa} className="rounded-tarjeta bg-white p-5 lg:w-72" aria-label={config.textos.etapas[etapa]}>
                <div className="flex items-baseline justify-between gap-2">
                  <h2 className="text-[17px] font-semibold tracking-tight">{config.textos.etapas[etapa]}</h2>
                  <span className="cifras text-[13px] text-tinta-suave">{deLaEtapa.length}</span>
                </div>
                <p className="cifras mt-0.5 text-[13px] text-tinta-suave">{formatearMoneda(total)}</p>

                <div className="mt-4 space-y-2">
                  {oportunidades === null ? (
                    !error && <Esqueleto filas={2} alto="h-20" />
                  ) : deLaEtapa.length === 0 ? (
                    <p className="rounded-control bg-lienzo px-4 py-5 text-center text-[13px] text-tinta-suave">{textos.vacio}</p>
                  ) : (
                    deLaEtapa.map((o) => (
                      <button
                        key={o.id}
                        type="button"
                        onClick={() => setEditando(o)}
                        className="block w-full rounded-2xl bg-lienzo p-4 text-left transition hover:bg-lavado focus:outline-none focus-visible:ring-2 focus-visible:ring-primario"
                      >
                        <span className="block text-[15px] leading-snug font-medium break-words">{o.titulo}</span>
                        <span className="mt-0.5 block truncate text-[13px] text-tinta-suave">{o.contacto?.nombre ?? 'Contacto'}</span>
                        <span className="cifras mt-2 block text-[15px] font-semibold">
                          {formatearMoneda(Number(etapa === 'ganada' ? o.monto_final : o.monto_estimado))}
                        </span>
                        <span className="mt-2 block text-[13px] leading-snug text-tinta-suave">
                          {etapa === 'perdida' && o.motivo_perdida ? (
                            <>Motivo: {o.motivo_perdida}</>
                          ) : (
                            <>
                              {textos.proximaAccion}: {o.proxima_accion}
                              {o.fecha_proxima_accion ? ` (${formatearFecha(`${o.fecha_proxima_accion}T12:00:00`)})` : ''}
                            </>
                          )}
                        </span>
                        <span className="mt-1 block truncate text-xs text-tinta-suave">{nombreAgente(o.agente_id)}</span>
                      </button>
                    ))
                  )}
                </div>
              </section>
            )
          })}
        </div>
      </div>

      {editando && (
        <FormularioOportunidad
          oportunidad={editando}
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
