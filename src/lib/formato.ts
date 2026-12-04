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
