import { useId, type TextareaHTMLAttributes } from 'react'

type Props = TextareaHTMLAttributes<HTMLTextAreaElement> & {
  etiqueta: string
  ayuda?: string
  error?: string
}

/**
 * Campo de texto de varias líneas, con el mismo estilo que <Campo>.
 * (Componente nuevo de esta app: conviene pasarlo a app-base.)
 */
export function AreaTexto({ etiqueta, ayuda, error, className = '', rows = 3, ...resto }: Props) {
  const id = useId()
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-2 block text-[13px] font-medium text-tinta-suave">
        {etiqueta}
      </label>
      <textarea
        id={id}
        rows={rows}
        {...resto}
        aria-invalid={error ? true : undefined}
        className="block w-full resize-y rounded-control bg-lienzo px-4 py-3 text-[15px] leading-relaxed text-tinta transition placeholder:text-tinta-suave/60 focus:bg-white focus:ring-2 focus:ring-primario focus:outline-none disabled:cursor-not-allowed disabled:text-tinta-suave"
      />
      {error ? (
        <p role="alert" className="mt-1.5 text-xs font-medium text-red-600">{error}</p>
      ) : (
        ayuda && <p className="mt-1.5 text-xs text-tinta-suave">{ayuda}</p>
      )}
    </div>
  )
}
