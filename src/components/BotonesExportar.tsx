import { useState } from 'react'
import { exportarExcel, exportarPDF, type OpcionesExportar } from '../lib/exportar'
import { useNegocio } from '../lib/negocio'
import { Boton } from './Boton'
import { IconoDescargar } from './Iconos'

/**
 * Botones "Excel" y "PDF" para descargar un listado con la marca de la app.
 * Solo se muestran si el rol tiene el permiso `datos.exportar`.
 *
 * Ejemplo:
 *   <BotonesExportar
 *     titulo="Productos"
 *     archivo="productos"
 *     filas={productos}
 *     columnas={[
 *       { titulo: 'Nombre', valor: (p) => p.nombre, ancho: 30 },
 *       { titulo: 'Precio', valor: (p) => p.precio, tipo: 'moneda' },
 *     ]}
 *   />
 *
 * Nota: el permiso solo oculta los botones. Quien ve los datos en pantalla
 * ya puede leerlos; lo que protege los datos son las reglas RLS.
 */
export function BotonesExportar<Fila>(props: Omit<OpcionesExportar<Fila>, 'subtitulo'> & { subtitulo?: string }) {
  const { negocio, puede } = useNegocio()
  const [formato, setFormato] = useState<'excel' | 'pdf' | null>(null)
  const [error, setError] = useState('')

  if (!puede('datos.exportar')) return null

  async function exportar(tipo: 'excel' | 'pdf') {
    setFormato(tipo)
    setError('')
    const opciones = { ...props, subtitulo: props.subtitulo ?? negocio.nombre }
    try {
      if (tipo === 'excel') await exportarExcel(opciones)
      else await exportarPDF(opciones)
    } catch (err) {
      console.error(err)
      setError('No se pudo exportar. Inténtalo de nuevo.')
    } finally {
      setFormato(null)
    }
  }

  const vacio = props.filas.length === 0

  return (
    <div className="flex flex-col items-start gap-1 sm:items-end">
      <div className="flex gap-2">
        <Boton
          variante="secundario"
          onClick={() => exportar('excel')}
          cargando={formato === 'excel'}
          disabled={vacio || formato !== null}
          title="Descargar en Excel"
        >
          {formato !== 'excel' && <IconoDescargar className="size-4" />}
          Excel
        </Boton>
        <Boton
          variante="secundario"
          onClick={() => exportar('pdf')}
          cargando={formato === 'pdf'}
          disabled={vacio || formato !== null}
          title="Descargar en PDF"
        >
          {formato !== 'pdf' && <IconoDescargar className="size-4" />}
          PDF
        </Boton>
      </div>
      {error && <p className="text-xs text-red-600">{error}</p>}
    </div>
  )
}
