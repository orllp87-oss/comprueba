import { config } from '../config'

/**
 * Aplica la marca de src/config.ts a la página:
 * colores, título de la pestaña, ícono e idioma.
 * Se ejecuta una sola vez al abrir la app (ver main.tsx).
 */
export function aplicarMarca() {
  const raiz = document.documentElement
  const { colores, negocio, region } = config

  // Colores -> variables CSS que usa Tailwind (ver src/index.css)
  raiz.style.setProperty('--marca-primario', colores.primario)
  raiz.style.setProperty('--marca-primario-texto', colores.primarioTexto)
  raiz.style.setProperty('--marca-secundario', colores.secundario)
  raiz.style.setProperty('--marca-fondo', colores.fondo)
  raiz.style.setProperty('--marca-menu', colores.menu)
  raiz.style.setProperty('--marca-menu-texto', colores.menuTexto)

  // Título de la pestaña del navegador
  document.title = negocio.nombre

  // Idioma de la página (ej: 'es-419' -> 'es')
  raiz.lang = region.idioma.split('-')[0]

  // Ícono de la pestaña (favicon) = logo del negocio
  let icono = document.querySelector<HTMLLinkElement>('link[rel="icon"]')
  if (!icono) {
    icono = document.createElement('link')
    icono.rel = 'icon'
    document.head.appendChild(icono)
  }
  icono.href = negocio.logo
}
