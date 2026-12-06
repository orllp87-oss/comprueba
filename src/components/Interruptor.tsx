import { useId } from 'react'

type Props = {
  etiqueta: string
  /** Explicación corta debajo de la etiqueta. */
  ayuda?: string
  activo: boolean
  onCambiar: (activo: boolean) => void
  disabled?: boolean
}

/**
 * Interruptor de encendido y apagado, con su texto al lado.
 * (Componente nuevo de esta app: conviene pasarlo a app-base.)
 */
export function Interruptor({ etiqueta, ayuda, activo, onCambiar, disabled }: Props) {
  const id = useId()
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="min-w-0">
        <label htmlFor={id} className="block text-[15px] font-medium">
          {etiqueta}
        </label>
        {ayuda && <p className="mt-1 text-[13px] leading-relaxed text-tinta-suave">{ayuda}</p>}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={activo}
        disabled={disabled}
        onClick={() => onCambiar(!activo)}
        className={`relative mt-0.5 h-7 w-12 shrink-0 rounded-full transition disabled:cursor-not-allowed disabled:opacity-50 ${activo ? 'bg-primario' : 'bg-lavado-fuerte'}`}
      >
        <span className={`absolute top-1 left-1 size-5 rounded-full bg-white transition-transform ${activo ? 'translate-x-5' : ''}`} />
      </button>
    </div>
  )
}
