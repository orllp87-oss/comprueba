import { useState } from 'react'
import { config } from '../config'
import { exportarExcel, type OpcionesExportar } from '../lib/exportar'
import { useNegocio } from '../lib/negocio'
import { Boton } from './Boton'
import { IconoDescargar } from './Iconos'

/**
 * Botón "Exportar a Excel" con la marca de la app.
 * Solo se muestra si el rol tiene el permiso `datos.exportar` (el Dueño).
 * Los reportes de esta app se exportan a Excel.
 */
export function BotonExcel<Fila>(props: Omit<OpcionesExportar<Fila>, 'subtitulo'> & { subtitulo?: string; tamano?: 'normal' | 'chico' }) {
  const { negocio, puede } = useNegocio()
  const [exportando, setExportando] = useState(false)
  const [error, setError] = useState('')

  if (!puede('datos.exportar')) return null

  async function exportar() {
    setExportando(true)
    setError('')
    try {
      await exportarExcel({ ...props, subtitulo: props.subtitulo ?? negocio.nombre })
    } catch (err) {
      console.error(err)
      setError('No se pudo exportar. Inténtalo de nuevo.')
    } finally {
      setExportando(false)
    }
  }

  return (
    <div className="flex flex-col items-start gap-1 sm:items-end">
      <Boton
        variante="secundario"
        tamano={props.tamano ?? 'normal'}
        onClick={exportar}
        cargando={exportando}
        disabled={props.filas.length === 0}
      >
        {!exportando && <IconoDescargar className="size-4" />}
        {config.textos.reportes.exportar}
      </Boton>
      {error && <p className="text-xs text-red-600">{error}</p>}
    </div>
  )
}
