import type { SheetData } from 'write-excel-file/browser'
import { config } from '../config'
import { formatearFecha, formatearMoneda, formatearNumero } from './formato'

/**
 * Exportar listados a Excel (.xlsx) y PDF con la marca de la app
 * (logo, nombre y colores de src/config.ts).
 *
 * Las librerías se cargan solo cuando alguien exporta, así no hacen
 * más pesada la app al abrirla.
 *
 * Lo más fácil es usar el componente <BotonesExportar> (components/),
 * que ya trae los dos botones y revisa el permiso `datos.exportar`.
 */

/** Una columna del listado. */
export type ColumnaExportar<Fila> = {
  /** Título de la columna. */
  titulo: string
  /** Cómo sacar el valor de cada fila. */
  valor: (fila: Fila) => string | number | boolean | Date | null | undefined
  /** Cómo mostrarlo. Por defecto: texto. */
  tipo?: 'texto' | 'numero' | 'moneda' | 'fecha'
  /** Ancho aproximado en caracteres (solo Excel). */
  ancho?: number
}

export type OpcionesExportar<Fila> = {
  /** Título del documento. Ej: "Productos". */
  titulo: string
  /** Línea debajo del título. Ej: el nombre del negocio. */
  subtitulo?: string
  /** Nombre del archivo, sin extensión. Ej: "productos". */
  archivo: string
  columnas: ColumnaExportar<Fila>[]
  filas: Fila[]
}

// ---------------------------------------------------------------
// Ayudantes
// ---------------------------------------------------------------

/** Fecha de hoy con el idioma de la app. */
function hoy() {
  return formatearFecha(new Date())
}

/** Valor como texto, con el formato de moneda, número o fecha de la app. */
function comoTexto<Fila>(columna: ColumnaExportar<Fila>, fila: Fila): string {
  const valor = columna.valor(fila)
  if (valor === null || valor === undefined || valor === '') return ''
  if (columna.tipo === 'moneda') return formatearMoneda(Number(valor))
  if (columna.tipo === 'numero') return formatearNumero(Number(valor))
  if (columna.tipo === 'fecha') return formatearFecha(valor as string | Date)
  if (typeof valor === 'boolean') return valor ? 'Sí' : 'No'
  return String(valor)
}

/** "#7A0BC0" -> [122, 11, 192] */
function hexARgb(hex: string): [number, number, number] {
  let limpio = hex.replace('#', '').trim()
  if (limpio.length === 3) limpio = [...limpio].map((c) => c + c).join('')
  const n = Number.parseInt(limpio.slice(0, 6), 16)
  if (Number.isNaN(n)) return [0, 0, 0]
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

/** Mezcla un color con blanco. `cantidad` = cuánto del color (0 a 1). */
function aclarar([r, g, b]: [number, number, number], cantidad: number): [number, number, number] {
  return [r, g, b].map((c) => Math.round(255 - (255 - c) * cantidad)) as [number, number, number]
}

/** Nombre de archivo seguro: sin tildes, espacios ni símbolos raros. */
function nombreArchivo(base: string) {
  const limpio = base
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-zA-Z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase()
  const fecha = new Date().toISOString().slice(0, 10)
  return `${limpio || 'listado'}-${fecha}`
}

/**
 * Convierte el logo (SVG o PNG) en una imagen PNG para el PDF.
 * Devuelve null si no se pudo cargar (el PDF sale igual, sin logo).
 */
async function logoEnPng(src: string, alto = 160): Promise<{ dataUrl: string; proporcion: number } | null> {
  try {
    const imagen = new Image()
    imagen.src = src
    await imagen.decode()

    // Proporción ancho/alto. En SVG la leemos del viewBox (más confiable).
    let proporcion = imagen.naturalWidth && imagen.naturalHeight ? imagen.naturalWidth / imagen.naturalHeight : 1
    if (src.toLowerCase().endsWith('.svg')) {
      const texto = await fetch(src).then((r) => r.text())
      const viewBox = texto.match(/viewBox="[\d.\-\s]*?\s([\d.]+)\s+([\d.]+)"/)
      if (viewBox) proporcion = Number(viewBox[1]) / Number(viewBox[2])
    }

    const lienzo = document.createElement('canvas')
    lienzo.height = alto
    lienzo.width = Math.max(1, Math.round(alto * proporcion))
    lienzo.getContext('2d')?.drawImage(imagen, 0, 0, lienzo.width, lienzo.height)
    return { dataUrl: lienzo.toDataURL('image/png'), proporcion }
  } catch {
    return null
  }
}

// ---------------------------------------------------------------
// Excel
// ---------------------------------------------------------------

export async function exportarExcel<Fila>(opciones: OpcionesExportar<Fila>) {
  const { default: writeExcelFile } = await import('write-excel-file/browser')
  const { colores, negocio } = config
  const { columnas, filas } = opciones
  const vacias = (n: number) => Array.from({ length: n }, () => null)

  const titulo = [
    { value: opciones.titulo, fontWeight: 'bold' as const, fontSize: 16, textColor: colores.primario, columnSpan: columnas.length },
    ...vacias(columnas.length - 1),
  ]
  const subtitulo = [
    { value: `${opciones.subtitulo ?? negocio.nombre} · ${hoy()}`, textColor: '#6B7280', columnSpan: columnas.length },
    ...vacias(columnas.length - 1),
  ]
  const encabezado = columnas.map((c) => ({
    value: c.titulo,
    fontWeight: 'bold' as const,
    backgroundColor: colores.primario,
    textColor: colores.primarioTexto,
    align: c.tipo === 'numero' || c.tipo === 'moneda' ? ('right' as const) : ('left' as const),
  }))

  const cuerpo = filas.map((fila, i) =>
    columnas.map((c) => {
      const valor = c.valor(fila)
      // Filas alternadas con un tono suave de la marca
      const fondo = i % 2 === 1 ? { backgroundColor: mezclaHex(colores.primario, 0.06) } : {}
      if (valor === null || valor === undefined || valor === '') return { value: '', ...fondo }
      if (c.tipo === 'numero') return { value: Number(valor), format: '#,##0', ...fondo }
      if (c.tipo === 'moneda') return { value: Number(valor), format: '#,##0.00', ...fondo }
      if (c.tipo === 'fecha') return { value: new Date(valor as string), format: 'dd/mm/yyyy', ...fondo }
      return { value: typeof valor === 'boolean' ? (valor ? 'Sí' : 'No') : String(valor), ...fondo }
    }),
  )

  // Al final, una línea con el nombre de la app
  const pie = [{ value: `Generado con ${negocio.nombre}`, textColor: '#9CA3AF', fontSize: 9, columnSpan: columnas.length }, ...vacias(columnas.length - 1)]

  const datos: SheetData = [titulo, subtitulo, [], encabezado, ...cuerpo, [], pie]
  await writeExcelFile(datos, {
    sheet: opciones.titulo.slice(0, 31),
    columns: columnas.map((c) => ({ width: c.ancho ?? 18 })),
    stickyRowsCount: 4,
  }).toFile(`${nombreArchivo(opciones.archivo)}.xlsx`)
}

/** Color de la marca mezclado con blanco, en formato "#RRGGBB" (para Excel). */
function mezclaHex(hex: string, cantidad: number) {
  return '#' + aclarar(hexARgb(hex), cantidad).map((c) => c.toString(16).padStart(2, '0')).join('').toUpperCase()
}

// ---------------------------------------------------------------
// PDF
// ---------------------------------------------------------------

export async function exportarPDF<Fila>(opciones: OpcionesExportar<Fila>) {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')])
  const { colores, negocio } = config
  const { columnas, filas } = opciones

  // Con muchas columnas, la hoja va horizontal
  // compress: true = archivo más liviano
  const doc = new jsPDF({
    orientation: columnas.length > 5 ? 'landscape' : 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  })
  const ancho = doc.internal.pageSize.getWidth()
  const alto = doc.internal.pageSize.getHeight()
  const margen = 14
  const primario = hexARgb(colores.primario)
  const textoPrimario = hexARgb(colores.primarioTexto)

  // Encabezado: logo a la izquierda, título y fecha a la derecha
  const logo = await logoEnPng(negocio.logo)
  if (logo) {
    const altoLogo = 12
    // 'FAST' comprime la imagen del logo
    doc.addImage(logo.dataUrl, 'PNG', margen, 10, Math.min(altoLogo * logo.proporcion, 50), altoLogo, undefined, 'FAST')
  }
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(16)
  doc.setTextColor(...primario)
  doc.text(opciones.titulo, ancho - margen, 16, { align: 'right' })
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  doc.setTextColor(107, 114, 128)
  doc.text(`${opciones.subtitulo ?? negocio.nombre} · ${hoy()}`, ancho - margen, 21.5, { align: 'right' })
  doc.setDrawColor(...primario)
  doc.setLineWidth(0.6)
  doc.line(margen, 26, ancho - margen, 26)

  // Tabla
  const numericas = columnas
    .map((c, i) => (c.tipo === 'numero' || c.tipo === 'moneda' ? i : -1))
    .filter((i) => i >= 0)

  autoTable(doc, {
    startY: 31,
    margin: { left: margen, right: margen, bottom: 18 },
    head: [columnas.map((c) => c.titulo)],
    // Algunos idiomas usan espacios especiales que el PDF no conoce: los cambiamos por espacios normales
    body: filas.map((fila) => columnas.map((c) => comoTexto(c, fila).replace(/[  ]/g, ' '))),
    styles: { font: 'helvetica', fontSize: 9, cellPadding: 2.5, textColor: [31, 41, 55] },
    headStyles: { fillColor: primario, textColor: textoPrimario, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: aclarar(primario, 0.06) },
    columnStyles: Object.fromEntries(numericas.map((i) => [i, { halign: 'right' as const }])),
  })

  // Pie de página en cada hoja: nombre de la app y número de página
  const paginas = doc.getNumberOfPages()
  for (let pagina = 1; pagina <= paginas; pagina++) {
    doc.setPage(pagina)
    doc.setFontSize(8)
    doc.setTextColor(156, 163, 175)
    doc.text(negocio.nombre, margen, alto - 8)
    doc.text(`Página ${pagina} de ${paginas}`, ancho - margen, alto - 8, { align: 'right' })
  }

  doc.save(`${nombreArchivo(opciones.archivo)}.pdf`)
}
