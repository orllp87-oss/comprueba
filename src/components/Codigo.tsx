import { useState } from 'react'
import { Boton } from './Boton'

/**
 * Texto para copiar con un clic (un comando, una dirección o una llave).
 * (Componente común a todas las apps: conviene pasarlo a app-base.)
 */
export function Codigo({ texto }: { texto: string }) {
  const [copiado, setCopiado] = useState(false)
  async function copiar() {
    try {
      await navigator.clipboard.writeText(texto)
      setCopiado(true)
      window.setTimeout(() => setCopiado(false), 2000)
    } catch {
      /* si el navegador no deja copiar, el texto se puede seleccionar a mano */
    }
  }
  return (
    <div className="flex items-start gap-2">
      <pre className="min-w-0 flex-1 overflow-x-auto rounded-control bg-lienzo px-4 py-3 font-mono text-[13px] leading-relaxed whitespace-pre-wrap break-all text-tinta">{texto}</pre>
      <Boton variante="secundario" tamano="chico" onClick={copiar}>
        {copiado ? 'Copiado' : 'Copiar'}
      </Boton>
    </div>
  )
}
