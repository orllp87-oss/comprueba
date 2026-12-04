import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { config } from '../config'
import { useNegocio } from '../lib/negocio'
import { useNotificaciones } from '../lib/notificaciones'
import type { Notificacion } from '../lib/tipos'
import { IconoCampana } from './Iconos'

/** Hace cuánto pasó algo, en palabras ("hace 5 min"). */
function haceCuanto(fecha: string) {
  const segundos = Math.max(0, (Date.now() - new Date(fecha).getTime()) / 1000)
  const formato = new Intl.RelativeTimeFormat(config.region.idioma, { numeric: 'auto' })
  if (segundos < 60) return formato.format(-Math.round(segundos), 'second')
  if (segundos < 3600) return formato.format(-Math.round(segundos / 60), 'minute')
  if (segundos < 86400) return formato.format(-Math.round(segundos / 3600), 'hour')
  return formato.format(-Math.round(segundos / 86400), 'day')
}

/**
 * Campana de notificaciones con contador y lista desplegable.
 * Cuando llega un aviso nuevo, también se recargan los permisos del usuario
 * (por ejemplo, si le cambiaron el rol o lo desactivaron).
 */
export function Campana() {
  const textos = config.textos.notificaciones
  const navigate = useNavigate()
  const { recargar } = useNegocio()
  const { notificaciones, sinLeer, marcarLeida, marcarTodas } = useNotificaciones(() => recargar())
  const [abierta, setAbierta] = useState(false)
  const cajaRef = useRef<HTMLDivElement>(null)

  // Cerrar al hacer clic afuera o con la tecla Escape
  useEffect(() => {
    if (!abierta) return
    const alClic = (e: MouseEvent) => {
      if (!cajaRef.current?.contains(e.target as Node)) setAbierta(false)
    }
    const alTecla = (e: KeyboardEvent) => e.key === 'Escape' && setAbierta(false)
    document.addEventListener('mousedown', alClic)
    document.addEventListener('keydown', alTecla)
    return () => {
      document.removeEventListener('mousedown', alClic)
      document.removeEventListener('keydown', alTecla)
    }
  }, [abierta])

  function abrir(n: Notificacion) {
    if (!n.leida) marcarLeida(n.id)
    setAbierta(false)
    if (n.enlace) navigate(n.enlace)
  }

  return (
    <div className="relative" ref={cajaRef}>
      <button
        onClick={() => setAbierta((v) => !v)}
        className="relative rounded-full p-2.5 text-tinta-suave transition-colors hover:bg-lavado hover:text-tinta"
        aria-label={sinLeer ? `${textos.titulo}: ${sinLeer} sin leer` : textos.titulo}
        aria-expanded={abierta}
      >
        <IconoCampana className="size-[22px]" />
        {sinLeer > 0 && (
          <span className="cifras absolute top-1 right-1 flex min-w-[18px] items-center justify-center rounded-full bg-primario px-1 text-[11px] leading-[18px] font-semibold text-primario-texto ring-2 ring-fondo">
            {sinLeer > 9 ? '9+' : sinLeer}
          </span>
        )}
      </button>

      {abierta && (
        <div className="absolute right-0 z-50 mt-2 w-[min(24rem,calc(100vw-2rem))] overflow-hidden rounded-[20px] bg-white/95 shadow-[0_24px_60px_-12px_rgb(0_0_0/0.25)] ring-1 ring-black/5 backdrop-blur-xl">
          <div className="flex items-center justify-between gap-2 px-5 pt-5 pb-3">
            <p className="text-[17px] font-semibold tracking-tight">{textos.titulo}</p>
            {sinLeer > 0 && (
              <button onClick={marcarTodas} className="text-[13px] font-medium text-primario hover:underline">
                {textos.marcarTodas}
              </button>
            )}
          </div>
          <ul className="max-h-[26rem] overflow-y-auto px-2 pb-2">
            {notificaciones.length === 0 && (
              <li className="px-4 py-10 text-center text-[15px] text-tinta-suave">{textos.vacio}</li>
            )}
            {notificaciones.map((n) => (
              <li key={n.id}>
                <button
                  onClick={() => abrir(n)}
                  className="flex w-full gap-3 rounded-control px-3 py-3 text-left transition-colors hover:bg-lienzo"
                >
                  <span
                    className={`mt-[7px] size-2 shrink-0 rounded-full ${n.leida ? 'bg-transparent' : 'bg-primario'}`}
                    aria-hidden="true"
                  />
                  <span className="min-w-0">
                    <span className={`block text-[15px] leading-snug ${n.leida ? 'text-tinta' : 'font-semibold text-tinta'}`}>{n.titulo}</span>
                    {n.mensaje && <span className="mt-0.5 block text-[13px] text-tinta-suave">{n.mensaje}</span>}
                    <span className="mt-1 block text-xs text-tinta-suave/80">{haceCuanto(n.creado_en)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
