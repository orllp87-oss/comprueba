import { useEffect, useState } from 'react'
import { Aviso } from '../components/Aviso'
import { BotonExcel } from '../components/BotonExcel'
import { Campo } from '../components/Campo'
import { EncabezadoPagina } from '../components/EncabezadoPagina'
import { Esqueleto } from '../components/EstadoVacio'
import { RequierePermiso } from '../components/Rutas'
import { Tabla } from '../components/Tabla'
import { Tarjeta } from '../components/Tarjeta'
import { config } from '../config'
import { reporteAgentes, reporteConversaciones, reporteOportunidades } from '../lib/crm'
import { formatearDuracion, formatearFecha, formatearMoneda, formatearNumero } from '../lib/formato'
import { useNegocio } from '../lib/negocio'
import type { FilaReporteAgentes, FilaReporteConversaciones, ReporteOportunidades } from '../lib/tipos'

/** Mes actual en formato AAAA-MM. */
function mesActual() {
  const hoy = new Date()
  return `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}`
}

/** Fecha de un día del reporte (viene como AAAA-MM-DD, sin hora). */
const dia = (fecha: string) => formatearFecha(`${fecha}T12:00:00`)

type Datos = { conversaciones: FilaReporteConversaciones[]; agentes: FilaReporteAgentes[]; oportunidades: ReporteOportunidades }

/**
 * Reportes (PRD 8): conversaciones, por agente y oportunidades, con filtro por mes.
 * El Dueño ve todo el equipo y exporta a Excel; el Agente ve solo lo suyo.
 */
export function Reportes() {
  return (
    <RequierePermiso permiso="reportes.ver">
      <ContenidoReportes />
    </RequierePermiso>
  )
}

function ContenidoReportes() {
  const textos = config.textos.reportes
  const { negocio, puede } = useNegocio()
  const [mes, setMes] = useState(mesActual)
  const [datos, setDatos] = useState<Datos | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!/^\d{4}-\d{2}$/.test(mes)) return
    let vigente = true
    setDatos(null)
    setError('')
    Promise.all([reporteConversaciones(negocio.id, mes), reporteAgentes(negocio.id, mes), reporteOportunidades(negocio.id, mes)])
      .then(([conversaciones, agentes, oportunidades]) => vigente && setDatos({ conversaciones, agentes, oportunidades }))
      .catch((err) => vigente && setError((err as Error).message))
    return () => {
      vigente = false
    }
  }, [negocio.id, mes])

  const nombreCanal = (plataforma: string) => config.textos.canalesNombres[plataforma] ?? plataforma
  const sinDatos = <p className="text-[15px] text-tinta-suave">{textos.sinDatos}</p>
  const totalNuevas = (datos?.conversaciones ?? []).reduce((s, f) => s + f.nuevas, 0)
  const totalCerradas = (datos?.conversaciones ?? []).reduce((s, f) => s + f.cerradas, 0)

  return (
    <>
      <EncabezadoPagina
        titulo={textos.titulo}
        descripcion={textos.descripcion}
        acciones={<Campo etiqueta={textos.mes} type="month" value={mes} max={mesActual()} onChange={(e) => setMes(e.target.value)} className="w-full sm:w-48" />}
      />

      {!puede('conversaciones.todas') && (
        <div className="mb-4">
          <Aviso tipo="info">{textos.soloTuyos}</Aviso>
        </div>
      )}
      {error && (
        <div className="mb-4">
          <Aviso tipo="error">{error}</Aviso>
        </div>
      )}

      <div className="space-y-4">
        {/* 1) Conversaciones */}
        <Tarjeta
          titulo={textos.conversaciones}
          descripcion={textos.conversacionesDescripcion}
          acciones={
            <BotonExcel
              titulo={`${textos.conversaciones} ${mes}`}
              archivo={`conversaciones-${mes}`}
              filas={datos?.conversaciones ?? []}
              columnas={[
                { titulo: 'Día', valor: (f) => `${f.dia}T12:00:00`, tipo: 'fecha', ancho: 14 },
                { titulo: 'Canal', valor: (f) => nombreCanal(f.plataforma), ancho: 16 },
                { titulo: 'Nuevas', valor: (f) => f.nuevas, tipo: 'numero', ancho: 12 },
                { titulo: 'Cerradas', valor: (f) => f.cerradas, tipo: 'numero', ancho: 12 },
              ]}
            />
          }
        >
          {!datos ? (
            !error && <Esqueleto filas={4} />
          ) : datos.conversaciones.length === 0 ? (
            sinDatos
          ) : (
            <>
              <div className="mb-6 flex flex-wrap gap-x-10 gap-y-3">
                <Cifra etiqueta="Nuevas" valor={formatearNumero(totalNuevas)} />
                <Cifra etiqueta="Cerradas" valor={formatearNumero(totalCerradas)} />
              </div>
              <Tabla
                filas={datos.conversaciones}
                clave={(f) => `${f.dia}-${f.plataforma}`}
                columnas={[
                  { titulo: 'Día', celda: (f) => <span className="cifras">{dia(f.dia)}</span> },
                  { titulo: 'Canal', celda: (f) => nombreCanal(f.plataforma) },
                  { titulo: 'Nuevas', celda: (f) => <span className="cifras">{formatearNumero(f.nuevas)}</span>, derecha: true },
                  { titulo: 'Cerradas', celda: (f) => <span className="cifras">{formatearNumero(f.cerradas)}</span>, derecha: true },
                ]}
              />
            </>
          )}
        </Tarjeta>

        {/* 2) Por agente */}
        <Tarjeta
          titulo={textos.agentes}
          descripcion={textos.agentesDescripcion}
          acciones={
            <BotonExcel
              titulo={`${textos.agentes} ${mes}`}
              archivo={`agentes-${mes}`}
              filas={datos?.agentes ?? []}
              columnas={[
                { titulo: 'Agente', valor: (f) => f.nombre, ancho: 28 },
                { titulo: 'Conversaciones atendidas', valor: (f) => f.atendidas, tipo: 'numero', ancho: 24 },
                { titulo: 'Primera respuesta (minutos)', valor: (f) => (f.primera_respuesta_seg === null ? null : Math.round(f.primera_respuesta_seg / 60)), tipo: 'numero', ancho: 26 },
                { titulo: 'Mensajes enviados', valor: (f) => f.enviados, tipo: 'numero', ancho: 18 },
              ]}
            />
          }
        >
          {!datos ? (
            !error && <Esqueleto filas={3} />
          ) : datos.agentes.length === 0 ? (
            sinDatos
          ) : (
            <Tabla
              filas={datos.agentes}
              clave={(f) => f.agente_id}
              columnas={[
                { titulo: 'Agente', celda: (f) => <span className="font-medium">{f.nombre}</span> },
                { titulo: 'Atendidas', celda: (f) => <span className="cifras">{formatearNumero(f.atendidas)}</span>, derecha: true },
                { titulo: 'Primera respuesta', celda: (f) => <span className="cifras">{formatearDuracion(f.primera_respuesta_seg)}</span>, derecha: true },
                { titulo: 'Enviados', celda: (f) => <span className="cifras">{formatearNumero(f.enviados)}</span>, derecha: true },
              ]}
            />
          )}
        </Tarjeta>

        {/* 3) Oportunidades */}
        <Tarjeta
          titulo={textos.oportunidades}
          descripcion={textos.oportunidadesDescripcion}
          acciones={
            <BotonExcel
              titulo={`${textos.oportunidades} ${mes}`}
              archivo={`oportunidades-${mes}`}
              filas={datos?.oportunidades.etapas ?? []}
              columnas={[
                { titulo: 'Etapa', valor: (f) => config.textos.etapas[f.etapa], ancho: 18 },
                { titulo: 'Cantidad', valor: (f) => f.cantidad, tipo: 'numero', ancho: 12 },
                { titulo: `Monto (${config.region.moneda})`, valor: (f) => f.monto, tipo: 'moneda', ancho: 18 },
              ]}
            />
          }
        >
          {!datos ? (
            !error && <Esqueleto filas={5} />
          ) : (
            <Tabla
              filas={datos.oportunidades.etapas}
              clave={(f) => f.etapa}
              columnas={[
                { titulo: 'Etapa', celda: (f) => <span className="font-medium">{config.textos.etapas[f.etapa]}</span> },
                { titulo: 'Cantidad', celda: (f) => <span className="cifras">{formatearNumero(f.cantidad)}</span>, derecha: true },
                { titulo: 'Monto', celda: (f) => <span className="cifras">{formatearMoneda(f.monto)}</span>, derecha: true },
              ]}
            />
          )}
        </Tarjeta>

        <Tarjeta
          titulo={textos.cerradas}
          acciones={
            <BotonExcel
              titulo={`${textos.cerradas} ${mes}`}
              archivo={`ganadas-y-perdidas-${mes}`}
              filas={datos?.oportunidades.cerradas ?? []}
              columnas={[
                { titulo: 'Oportunidad', valor: (f) => f.titulo, ancho: 30 },
                { titulo: 'Contacto', valor: (f) => f.contacto, ancho: 24 },
                { titulo: 'Resultado', valor: (f) => config.textos.etapas[f.etapa], ancho: 12 },
                { titulo: `Monto (${config.region.moneda})`, valor: (f) => f.monto, tipo: 'moneda', ancho: 16 },
                { titulo: 'Motivo', valor: (f) => f.motivo ?? '', ancho: 36 },
                { titulo: 'Agente', valor: (f) => f.agente, ancho: 22 },
                { titulo: 'Fecha', valor: (f) => f.fecha, tipo: 'fecha', ancho: 14 },
              ]}
            />
          }
        >
          {!datos ? (
            !error && <Esqueleto filas={3} />
          ) : datos.oportunidades.cerradas.length === 0 ? (
            sinDatos
          ) : (
            <Tabla
              filas={datos.oportunidades.cerradas}
              clave={(f) => f.id}
              columnas={[
                {
                  titulo: 'Oportunidad',
                  celda: (f) => (
                    <>
                      <span className="block font-medium">{f.titulo}</span>
                      <span className="block text-[13px] text-tinta-suave">{f.contacto}</span>
                      {f.motivo && <span className="block text-[13px] text-tinta-suave">Motivo: {f.motivo}</span>}
                    </>
                  ),
                },
                { titulo: 'Resultado', celda: (f) => config.textos.etapas[f.etapa] },
                { titulo: 'Agente', celda: (f) => f.agente, soloComputador: true },
                { titulo: 'Fecha', celda: (f) => <span className="cifras">{formatearFecha(f.fecha)}</span>, soloComputador: true },
                { titulo: 'Monto', celda: (f) => <span className="cifras">{formatearMoneda(f.monto)}</span>, derecha: true },
              ]}
            />
          )}
        </Tarjeta>
      </div>
    </>
  )
}

/** Cifra grande con su etiqueta. */
function Cifra({ etiqueta, valor }: { etiqueta: string; valor: string }) {
  return (
    <div>
      <p className="text-[13px] text-tinta-suave">{etiqueta}</p>
      <p className="cifras mt-1 text-[32px] leading-none font-bold tracking-[-0.03em]">{valor}</p>
    </div>
  )
}
