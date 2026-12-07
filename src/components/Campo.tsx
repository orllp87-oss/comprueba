import { useId, type InputHTMLAttributes } from 'react'

type Props = InputHTMLAttributes<HTMLInputElement> & {
  etiqueta: string
  ayuda?: string
}

/** Campo de formulario con su etiqueta. Fondo gris suave, sin bordes. */
export function Campo({ etiqueta, ayuda, className = '', ...resto }: Props) {
  const id = useId()
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-2 block text-[13px] font-medium text-tinta-suave">
        {etiqueta}
      </label>
      <input
        id={id}
        {...resto}
        className="block h-12 w-full rounded-control bg-lienzo px-4 text-[15px] text-tinta transition placeholder:text-tinta-suave/60 focus:bg-white focus:ring-2 focus:ring-primario focus:outline-none disabled:cursor-not-allowed disabled:text-tinta-suave"
      />
      {ayuda && <p className="mt-1.5 text-xs text-tinta-suave">{ayuda}</p>}
    </div>
  )
}
