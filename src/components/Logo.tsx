import { config } from '../config'

type Props = {
  /** Muestra el nombre del negocio al lado del logo. */
  conNombre?: boolean
  /** Color del nombre (por defecto hereda el color del texto). */
  className?: string
}

/** Logo y nombre del negocio, tomados de src/config.ts. */
export function Logo({ conNombre = true, className = '' }: Props) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <img src={config.negocio.logo} alt="" className="h-8 w-auto max-w-24 shrink-0 object-contain" />
      {conNombre && (
        <span className="truncate text-[17px] font-semibold tracking-tight">{config.negocio.nombre}</span>
      )}
    </span>
  )
}
