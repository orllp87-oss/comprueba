import { Link } from 'react-router'
import { config } from '../../config'
import { useBandeja } from '../../lib/bandeja'
import { formatearMomento } from '../../lib/formato'
import type { Conversacion } from '../../lib/tipos'
import { IconoCanal } from '../Iconos'

type Props = {
  conversaciones: Conversacion[]
  /** Conversación abierta en el chat (se resalta). */
  activaId: number | null
}

/** Lista de conversaciones de la bandeja: canal, nombre, último mensaje, hora, no leídos y agente. */
export function ListaConversaciones({ conversaciones, activaId }: Props) {
  const { nombreAgente, etiquetas } = useBandeja()
  const nombreEtiqueta = (id: number) => etiquetas.find((e) => e.id === id)?.nombre

  return (
    <ul className="divide-y divide-linea" aria-label="Conversaciones">
      {conversaciones.map((c) => {
        const activa = c.id === activaId
        const nombre = c.contacto?.nombre ?? 'Contacto'
        return (
          <li key={c.id}>
            <Link
              to={`/conversaciones/${c.id}`}
              aria-current={activa ? 'true' : undefined}
              className={`flex gap-3 px-4 py-3.5 transition-colors sm:px-5 ${activa ? 'bg-primario/5' : 'hover:bg-lienzo'}`}
            >
              <IconoCanal plataforma={c.plataforma} className="mt-0.5 size-9" />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <p className={`truncate text-[15px] ${c.no_leidos > 0 ? 'font-semibold' : 'font-medium'}`}>{nombre}</p>
                  {c.ultimo_mensaje_en && (
                    <span className="cifras shrink-0 text-xs text-tinta-suave">{formatearMomento(c.ultimo_mensaje_en)}</span>
                  )}
                </div>
                <div className="mt-0.5 flex items-center justify-between gap-2">
                  <p className={`truncate text-[13px] ${c.no_leidos > 0 ? 'text-tinta' : 'text-tinta-suave'}`}>
                    {c.ultimo_texto ?? 'Sin mensajes'}
                  </p>
                  {c.no_leidos > 0 && (
                    <span
                      className="cifras flex min-w-5 shrink-0 items-center justify-center rounded-full bg-primario px-1.5 text-[11px] leading-5 font-semibold text-primario-texto"
                      aria-label={`${c.no_leidos} sin leer`}
                    >
                      {c.no_leidos > 99 ? '99+' : c.no_leidos}
                    </span>
                  )}
                </div>
                <p className="mt-1 truncate text-xs text-tinta-suave">
                  {c.agente_id ? nombreAgente(c.agente_id) : config.textos.bandeja.sinAsignar}
                </p>
                {(c.pide_persona || (c.etiquetas?.length ?? 0) > 0) && (
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {c.pide_persona && (
                      <span className="rounded-full bg-primario px-2 py-0.5 text-[11px] font-medium text-primario-texto">{config.textos.bandeja.pidePersona}</span>
                    )}
                    {c.etiquetas?.map((e) => {
                      const texto = nombreEtiqueta(e.etiqueta_id)
                      return texto ? (
                        <span key={e.etiqueta_id} className="rounded-full bg-lavado px-2 py-0.5 text-[11px] font-medium text-tinta">{texto}</span>
                      ) : null
                    })}
                  </div>
                )}
              </div>
            </Link>
          </li>
        )
      })}
    </ul>
  )
}
