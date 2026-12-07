import type { ReactNode } from 'react'

type Props = {
  titulo?: string
  descripcion?: string
  /** Botones u otros elementos a la derecha del título. */
  acciones?: ReactNode
  children: ReactNode
  className?: string
}

/** Superficie blanca con esquinas muy redondeadas, sin bordes ni sombras. */
export function Tarjeta({ titulo, descripcion, acciones, children, className = '' }: Props) {
  const tieneEncabezado = titulo || descripcion || acciones
  return (
    <section className={`rounded-tarjeta bg-white p-6 sm:p-8 ${className}`}>
      {tieneEncabezado && (
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            {titulo && <h2 className="text-[21px] leading-tight font-semibold tracking-tight">{titulo}</h2>}
            {descripcion && <p className="mt-1.5 text-[15px] leading-relaxed text-tinta-suave">{descripcion}</p>}
          </div>
          {acciones}
        </div>
      )}
      <div className={tieneEncabezado ? 'mt-6' : ''}>{children}</div>
    </section>
  )
}
