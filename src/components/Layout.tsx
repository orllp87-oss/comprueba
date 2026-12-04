import { useState } from 'react'
import { Outlet } from 'react-router'
import { config } from '../config'
import { Campana } from './Campana'
import { IconoMenu } from './Iconos'
import { Logo } from './Logo'
import { MenuLateral } from './MenuLateral'

/**
 * Estructura de las pantallas con sesión iniciada:
 * menú lateral blanco a la izquierda + barra superior translúcida + contenido.
 * En celular el menú se esconde y se abre con el botón ☰.
 */
export function Layout() {
  const [menuAbierto, setMenuAbierto] = useState(false)

  return (
    <div className="flex min-h-dvh flex-col lg:pl-64">
      <MenuLateral abierto={menuAbierto} onCerrar={() => setMenuAbierto(false)} />

      {/* Fondo detrás del menú (solo celular) */}
      {menuAbierto && (
        <div
          className="fixed inset-0 z-30 bg-black/20 backdrop-blur-sm lg:hidden"
          onClick={() => setMenuAbierto(false)}
        />
      )}

      {/* Barra superior translúcida: menú y logo (celular) y campana */}
      <header className="sticky top-0 z-20 flex h-16 items-center gap-2 bg-fondo/80 px-4 backdrop-blur-xl backdrop-saturate-150 sm:px-6 lg:px-12">
        <button
          onClick={() => setMenuAbierto(true)}
          className="-ml-2 rounded-full p-2 text-tinta hover:bg-lavado lg:hidden"
          aria-label="Abrir menú"
        >
          <IconoMenu />
        </button>
        <Logo className="min-w-0 text-tinta lg:hidden" />
        <div className="ml-auto">
          <Campana />
        </div>
      </header>

      {/* Contenido de cada pantalla */}
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pt-6 pb-16 sm:px-6 lg:px-12 lg:pt-10">
        <Outlet />
      </main>

      <footer className="px-4 pb-8 text-center text-xs text-tinta-suave sm:px-6 lg:px-12">
        {config.textos.piePagina}
      </footer>
    </div>
  )
}
