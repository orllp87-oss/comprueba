import type { ReactNode } from 'react'

type Props = {
  titulo: string
  descripcion?: string
  /** Botones u otros elementos a la derecha del título. */
  acciones?: ReactNode
}

/** Título grande y descripción al inicio de cada pantalla. */
export function EncabezadoPagina({ titulo, descripcion, acciones }: Props) {
  return (
    <div className="mb-10 flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-[32px] leading-[1.08] font-bold tracking-[-0.025em] sm:text-[40px]">{titulo}</h1>
        {descripcion && (
          <p className="mt-3 max-w-xl text-[17px] leading-relaxed text-tinta-suave">{descripcion}</p>
        )}
      </div>
      {acciones}
    </div>
  )
}
