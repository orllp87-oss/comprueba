import { useId, type SelectHTMLAttributes } from 'react'
import { IconoFlechaAbajo } from './Iconos'

type Opcion = { valor: string; texto: string }

type Props = SelectHTMLAttributes<HTMLSelectElement> & {
  /** Texto encima de la lista. Si no se pone, la lista va sola (ej: dentro de una tabla). */
  etiqueta?: string
  opciones: Opcion[]
  ayuda?: string
  /** "normal" para formularios; "chico" dentro de listas. */
  tamano?: 'normal' | 'chico'
}

/** Lista desplegable con el mismo estilo que <Campo>. */
export function Selector({ etiqueta, opciones, ayuda, tamano = 'normal', className = '', ...resto }: Props) {
  const id = useId()
  const medidas = tamano === 'chico' ? 'h-9 rounded-full pl-4 pr-9 text-[13px] font-medium' : 'h-12 rounded-control pl-4 pr-10 text-[15px]'

  return (
    <div className={className}>
      {etiqueta && (
        <label htmlFor={id} className="mb-2 block text-[13px] font-medium text-tinta-suave">
          {etiqueta}
        </label>
      )}
      <div className="relative">
        <select
          id={id}
          {...resto}
          className={`block w-full cursor-pointer appearance-none bg-lienzo text-tinta transition focus:bg-white focus:ring-2 focus:ring-primario focus:outline-none disabled:cursor-not-allowed disabled:text-tinta-suave ${medidas}`}
        >
          {opciones.map((o) => (
            <option key={o.valor} value={o.valor}>
              {o.texto}
            </option>
          ))}
        </select>
        <IconoFlechaAbajo
          className={`pointer-events-none absolute top-1/2 -translate-y-1/2 text-tinta-suave ${tamano === 'chico' ? 'right-3 size-3.5' : 'right-4 size-4'}`}
        />
      </div>
      {ayuda && <p className="mt-1.5 text-xs text-tinta-suave">{ayuda}</p>}
    </div>
  )
}
