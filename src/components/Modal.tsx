import { useEffect, type ReactNode } from 'react'
import { IconoCerrar } from './Iconos'

type Props = {
  titulo: string
  descripcion?: string
  /** Se llama al cerrar con la X, con la tecla Esc o tocando fuera. */
  onCerrar: () => void
  children: ReactNode
}

/**
 * Ventana que aparece encima de la pantalla (para formularios cortos).
 * En celular sube desde abajo y ocupa todo el ancho.
 * (Componente nuevo de esta app: conviene pasarlo a app-base.)
 */
export function Modal({ titulo, descripcion, onCerrar, children }: Props) {
  // Cerrar con Esc y evitar que la página de atrás se desplace
  useEffect(() => {
    const alPulsar = (e: KeyboardEvent) => e.key === 'Escape' && onCerrar()
    document.addEventListener('keydown', alPulsar)
    const anterior = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', alPulsar)
      document.body.style.overflow = anterior
    }
  }, [onCerrar])

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-tinta/40 sm:items-center sm:p-6"
      onMouseDown={(e) => e.target === e.currentTarget && onCerrar()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={titulo}
        className="max-h-[92dvh] w-full overflow-y-auto rounded-t-tarjeta bg-white p-6 sm:max-w-xl sm:rounded-tarjeta sm:p-8"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-[21px] leading-tight font-semibold tracking-tight">{titulo}</h2>
            {descripcion && <p className="mt-1.5 text-[15px] leading-relaxed text-tinta-suave">{descripcion}</p>}
          </div>
          <button
            type="button"
            onClick={onCerrar}
            aria-label="Cerrar"
            className="-mt-1 -mr-2 flex size-10 shrink-0 items-center justify-center rounded-full text-tinta-suave transition hover:bg-lienzo focus:outline-none focus-visible:ring-2 focus-visible:ring-primario"
          >
            <IconoCerrar className="size-5" />
          </button>
        </div>
        <div className="mt-6">{children}</div>
      </div>
    </div>
  )
}
