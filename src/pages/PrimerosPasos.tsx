import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router'
import { Aviso } from '../components/Aviso'
import { EncabezadoPagina } from '../components/EncabezadoPagina'
import { Esqueleto } from '../components/EstadoVacio'
import { IconoCheck } from '../components/Iconos'
import { RequierePermiso } from '../components/Rutas'
import { Tarjeta } from '../components/Tarjeta'
import { config } from '../config'
import { datosGuia } from '../lib/crm'
import { useNegocio } from '../lib/negocio'
import type { DatosGuia } from '../lib/tipos'

/**
 * Primeros pasos (PRD 10): misiones de config.ts que se marcan solas
 * según los datos reales del negocio (función datos_guia de la base de datos).
 */
export function PrimerosPasos() {
  return (
    <RequierePermiso permiso="negocio.editar">
      <ContenidoPrimerosPasos />
    </RequierePermiso>
  )
}

function ContenidoPrimerosPasos() {
  const textos = config.textos.primerosPasos
  const { negocio } = useNegocio()
  const [datos, setDatos] = useState<DatosGuia | null>(null)
  const [error, setError] = useState('')

  const cargar = useCallback(() => {
    datosGuia(negocio.id)
      .then((d) => {
        setDatos(d)
        setError('')
      })
      .catch(() => setError('No se pudo cargar la guía. Revisa tu conexión y vuelve a intentar.'))
  }, [negocio.id])

  useEffect(() => {
    cargar()
    // Si vuelve desde otra pestaña (por ejemplo, después de escribirse desde el celular), se actualiza sola
    const alVolver = () => document.visibilityState === 'visible' && cargar()
    document.addEventListener('visibilitychange', alVolver)
    return () => document.removeEventListener('visibilitychange', alVolver)
  }, [cargar])

  const misiones = textos.misiones
  const hechas = datos ? misiones.filter((m) => datos[m.clave]).length : 0

  return (
    <>
      <EncabezadoPagina titulo={textos.titulo} descripcion={textos.descripcion} />

      {error && (
        <div className="mb-6">
          <Aviso tipo="error">{error}</Aviso>
        </div>
      )}

      <Tarjeta>
        {!datos ? (
          !error && <Esqueleto filas={misiones.length} alto="h-16" />
        ) : (
          <>
            <p className="text-[15px] text-tinta-suave">
              <span className="cifras font-semibold text-tinta">
                {hechas} de {misiones.length}
              </span>{' '}
              {hechas === misiones.length ? textos.completo : 'pasos completados'}
            </p>
            <div
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={misiones.length}
              aria-valuenow={hechas}
              aria-label="Avance de la guía"
              className="mt-3 h-2 overflow-hidden rounded-full bg-lienzo"
            >
              <div className="h-full rounded-full bg-primario transition-all" style={{ width: `${(hechas / misiones.length) * 100}%` }} />
            </div>

            <ol className="mt-6 -mb-1 divide-y divide-linea">
              {misiones.map((m, i) => {
                const lista = Boolean(datos[m.clave])
                return (
                  <li key={m.clave} data-mision={m.clave} data-lista={lista} className="flex flex-wrap items-center gap-x-4 gap-y-3 py-4">
                    <span
                      aria-hidden
                      className={`flex size-10 shrink-0 items-center justify-center rounded-full text-[15px] font-semibold ${
                        lista ? 'bg-emerald-50 text-emerald-800' : 'bg-lienzo text-tinta-suave'
                      }`}
                    >
                      {lista ? <IconoCheck className="size-6" /> : i + 1}
                    </span>
                    <div className="min-w-0 flex-1 basis-52">
                      <p className={`text-[15px] font-medium ${lista ? 'text-tinta-suave line-through' : ''}`}>{m.titulo}</p>
                      <p className="text-[13px] leading-relaxed text-tinta-suave">{lista ? 'Completado' : m.ayuda}</p>
                    </div>
                    {!lista && (
                      <Link
                        to={m.ruta}
                        className="inline-flex h-9 shrink-0 items-center rounded-full bg-lavado px-4 text-[13px] font-medium transition hover:bg-lavado-fuerte"
                      >
                        {m.boton}
                      </Link>
                    )}
                  </li>
                )
              })}
            </ol>
          </>
        )}
      </Tarjeta>
    </>
  )
}
