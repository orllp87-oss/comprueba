import type { ComponentType, ReactNode } from 'react'

type Props = {
  Icono?: ComponentType<{ className?: string }>
  titulo: string
  texto?: string
  /** Botón para crear el primer elemento. */
  accion?: ReactNode
}

/**
 * Mensaje amable cuando una lista todavía no tiene nada.
 * (Componente nuevo de esta app: conviene pasarlo a app-base.)
 */
export function EstadoVacio({ Icono, titulo, texto, accion }: Props) {
  return (
    <div className="flex flex-col items-center px-4 py-10 text-center">
      {Icono && (
        <span className="mb-5 flex size-14 items-center justify-center rounded-full bg-primario/10 text-primario">
          <Icono className="size-7" />
        </span>
      )}
      <p className="text-[19px] font-semibold tracking-tight">{titulo}</p>
      {texto && <p className="mt-2 max-w-sm text-[15px] leading-relaxed text-tinta-suave">{texto}</p>}
      {accion && <div className="mt-6">{accion}</div>}
    </div>
  )
}

/** Filas grises que se muestran mientras carga una lista. */
export function Esqueleto({ filas = 3, alto = 'h-14' }: { filas?: number; alto?: string }) {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Cargando">
      {Array.from({ length: filas }, (_, i) => (
        <div key={i} className={`${alto} animate-pulse rounded-control bg-lienzo`} />
      ))}
    </div>
  )
}
