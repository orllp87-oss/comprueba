import { config } from '../config'

/**
 * Funciones para mostrar números, dinero y fechas
 * con el idioma y la moneda definidos en src/config.ts.
 */

const formatoMoneda = new Intl.NumberFormat(config.region.idioma, {
  style: 'currency',
  currency: config.region.moneda,
})

const formatoNumero = new Intl.NumberFormat(config.region.idioma)

const formatoFecha = new Intl.DateTimeFormat(config.region.idioma, {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
})

/** Ej: 1234.5 -> "USD 1,234.50" (según idioma y moneda) */
export function formatearMoneda(valor: number) {
  return formatoMoneda.format(valor)
}

/** Ej: 1234 -> "1,234" */
export function formatearNumero(valor: number) {
  return formatoNumero.format(valor)
}

/** Ej: "2026-11-28T10:00:00Z" -> "28 nov 2026" */
export function formatearFecha(fecha: string | Date) {
  return formatoFecha.format(new Date(fecha))
}

const formatoHora = new Intl.DateTimeFormat(config.region.idioma, { hour: '2-digit', minute: '2-digit' })
const formatoDiaCorto = new Intl.DateTimeFormat(config.region.idioma, { day: 'numeric', month: 'short' })
const formatoDiaLargo = new Intl.DateTimeFormat(config.region.idioma, { weekday: 'long', day: 'numeric', month: 'long' })

/** Ej: "14:05" */
export function formatearHora(fecha: string | Date) {
  return formatoHora.format(new Date(fecha))
}

const mismoDia = (a: Date, b: Date) => a.toDateString() === b.toDateString()

/** Para listas: la hora si es de hoy, "Ayer", o el día ("28 nov"). */
export function formatearMomento(fecha: string | Date) {
  const d = new Date(fecha)
  const hoy = new Date()
  if (mismoDia(d, hoy)) return formatoHora.format(d)
  const ayer = new Date(hoy)
  ayer.setDate(hoy.getDate() - 1)
  if (mismoDia(d, ayer)) return 'Ayer'
  return formatoDiaCorto.format(d)
}

/** Separador de días dentro del chat: "Hoy", "Ayer" o "lunes, 30 de noviembre". */
export function formatearDia(fecha: string | Date) {
  const d = new Date(fecha)
  const hoy = new Date()
  if (mismoDia(d, hoy)) return 'Hoy'
  const ayer = new Date(hoy)
  ayer.setDate(hoy.getDate() - 1)
  if (mismoDia(d, ayer)) return 'Ayer'
  return formatoDiaLargo.format(d)
}

/** Segundos en palabras cortas: 45 -> "45 s", 300 -> "5 min", 5400 -> "1 h 30 min". */
export function formatearDuracion(segundos: number | null | undefined) {
  if (segundos === null || segundos === undefined) return 'Sin datos'
  if (segundos < 60) return `${Math.round(segundos)} s`
  const minutos = Math.round(segundos / 60)
  if (minutos < 60) return `${minutos} min`
  const horas = Math.floor(minutos / 60)
  const resto = minutos % 60
  if (horas < 24) return resto ? `${horas} h ${resto} min` : `${horas} h`
  const dias = Math.floor(horas / 24)
  return `${dias} d ${horas % 24} h`
}
