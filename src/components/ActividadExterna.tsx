import { useEffect, useState } from 'react'
import { config } from '../config'
import { actividadDeContacto, momento, type ActividadExterna as Actividad } from '../lib/conexiones'

type Props = {
  contactoId: number
  /** Texto cuando no hay nada. Si no se pasa, el componente no muestra nada cuando está vacío. */
  vacio?: string
  /** Título encima de la lista (solo se muestra si hay algo, o si hay texto de vacío). */
  titulo?: string
}

/**
 * Lo que otras apps avisaron sobre un contacto (citas, ventas...), unido por
 * su teléfono o su correo. Llega por el módulo Conexiones.
 * (Componente común a todas las apps: conviene pasarlo a app-base.)
 */
export function ActividadExterna({ contactoId, vacio, titulo }: Props) {
  const [actividad, setActividad] = useState<Actividad[] | null>(null)

  useEffect(() => {
    setActividad(null)
    actividadDeContacto(contactoId).then(setActividad).catch(() => setActividad([]))
  }, [contactoId])

  if (actividad === null || (actividad.length === 0 && !vacio)) return null

  return (
    <section data-actividad-externa>
      {titulo && <h3 className="text-[13px] font-medium text-tinta-suave">{titulo}</h3>}
      {actividad.length === 0 ? (
        <p className="text-[15px] text-tinta-suave">{vacio}</p>
      ) : (
        <ul className={`divide-y divide-linea ${titulo ? 'mt-1' : '-my-1'}`}>
          {actividad.map((a) => (
            <li key={a.id} className="py-2.5">
              <p className="text-[15px] font-medium break-words">{a.titulo}</p>
              {a.detalle && <p className="text-[13px] break-words text-tinta-suave">{a.detalle}</p>}
              <p className="mt-0.5 text-xs text-tinta-suave">
                {config.textos.conexiones.apps[a.app] ?? a.app}, {momento(a.fecha ?? a.recibido_en)}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
