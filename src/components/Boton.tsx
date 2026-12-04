import type { ButtonHTMLAttributes } from 'react'

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  /**
   * "principal"  -> color de la marca (la acción más importante de la pantalla)
   * "secundario" -> gris suave (acciones de apoyo)
   */
  variante?: 'principal' | 'secundario'
  /** "normal" por defecto; "grande" al lado de un campo (misma altura); "chico" dentro de listas. */
  tamano?: 'normal' | 'grande' | 'chico'
  /** Muestra un indicador de carga y desactiva el botón. */
  cargando?: boolean
}

/** Botón redondeado (tipo píldora) con los colores de la marca. */
export function Boton({
  variante = 'principal',
  tamano = 'normal',
  cargando = false,
  className = '',
  children,
  disabled,
  ...resto
}: Props) {
  const estilos =
    variante === 'principal'
      ? 'bg-primario text-primario-texto hover:brightness-110'
      : 'bg-lavado text-tinta hover:bg-lavado-fuerte'

  const medidas = {
    chico: 'h-9 px-4 text-[13px]',
    normal: 'h-11 px-5 text-[15px]',
    grande: 'h-12 px-6 text-[15px]',
  }[tamano]

  return (
    <button
      {...resto}
      disabled={disabled || cargando}
      className={`inline-flex shrink-0 items-center justify-center gap-2 rounded-full font-medium whitespace-nowrap transition focus:outline-none focus-visible:ring-2 focus-visible:ring-primario focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 ${medidas} ${estilos} ${className}`}
    >
      {cargando && (
        <span className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
      )}
      {children}
    </button>
  )
}
