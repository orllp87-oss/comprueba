import type { ReactNode } from 'react'

type Props = {
  tipo?: 'error' | 'exito' | 'info'
  children: ReactNode
}

/** Mensaje de error, éxito o información. */
export function Aviso({ tipo = 'info', children }: Props) {
  const estilos = {
    error: 'bg-red-50 text-red-700',
    exito: 'bg-emerald-50 text-emerald-800',
    info: 'bg-primario/5 text-tinta',
  }[tipo]

  return (
    <div
      role={tipo === 'error' ? 'alert' : 'status'}
      className={`rounded-2xl px-5 py-3.5 text-[15px] leading-relaxed ${estilos}`}
    >
      {children}
    </div>
  )
}
