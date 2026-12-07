import type { ReactNode } from 'react'

export type ColumnaTabla<Fila> = {
  titulo: string
  celda: (fila: Fila) => ReactNode
  /** Alinea a la derecha (para cifras). */
  derecha?: boolean
  /** La columna se oculta en celular para que la tabla quepa. */
  soloComputador?: boolean
}

type Props<Fila> = {
  columnas: ColumnaTabla<Fila>[]
  filas: Fila[]
  clave: (fila: Fila) => string | number
  /** Si se indica, la fila completa se puede tocar (ej: abrir la ficha). */
  onFila?: (fila: Fila) => void
}

/**
 * Tabla sencilla con el estilo de la app: sin bordes, con líneas finas entre filas.
 * En celular muestra solo las columnas principales.
 * (Componente nuevo de esta app: conviene pasarlo a app-base.)
 */
export function Tabla<Fila>({ columnas, filas, clave, onFila }: Props<Fila>) {
  const clases = (c: ColumnaTabla<Fila>) =>
    `${c.derecha ? 'text-right' : 'text-left'} ${c.soloComputador ? 'hidden md:table-cell' : ''}`

  return (
    <div className="-mx-1 overflow-x-auto sm:-mx-2">
      <table className="w-full border-collapse text-[15px]">
        <thead>
          <tr>
            {columnas.map((c) => (
              <th key={c.titulo} scope="col" className={`px-1 pb-3 align-bottom sm:px-2 text-[13px] leading-tight font-medium text-tinta-suave ${clases(c)}`}>
                {c.titulo}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-linea">
          {filas.map((fila) => (
            <tr
              key={clave(fila)}
              onClick={onFila ? () => onFila(fila) : undefined}
              onKeyDown={onFila ? (e) => e.key === 'Enter' && onFila(fila) : undefined}
              tabIndex={onFila ? 0 : undefined}
              className={onFila ? 'cursor-pointer transition hover:bg-lienzo focus:bg-lienzo focus:outline-none' : ''}
            >
              {columnas.map((c) => (
                <td key={c.titulo} className={`px-1 py-3.5 align-middle sm:px-2 ${clases(c)}`}>
                  {c.celda(fila)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
