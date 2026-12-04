import type { ComponentType } from 'react'
import { NavLink } from 'react-router'
import { config } from '../config'
import { cerrarSesion, useAuth } from '../lib/auth'
import { useNegocio } from '../lib/negocio'
import {
  IconoAjustes, IconoBandeja, IconoBandera, IconoCanales, IconoCerrar, IconoChispa, IconoEmbudo, IconoEquipo,
  IconoFlechaAbajo, IconoGrafico, IconoPersona, IconoRayo, IconoSalir,
} from './Iconos'
import { Logo } from './Logo'

/**
 * Opciones del menú lateral.
 * Para agregar una pantalla nueva: créala en src/pages, agrégala aquí
 * y regístrala en src/App.tsx.
 * `permiso` (opcional): la opción solo se muestra si el rol tiene ese permiso.
 */
const opciones: {
  ruta: string
  texto: string
  Icono: ComponentType<{ className?: string }>
  permiso?: string
}[] = [
  { ruta: '/', texto: config.textos.menu.bandeja, Icono: IconoBandeja, permiso: 'conversaciones.ver' },
  { ruta: '/contactos', texto: config.textos.menu.contactos, Icono: IconoPersona, permiso: 'conversaciones.ver' },
  { ruta: '/oportunidades', texto: config.textos.menu.oportunidades, Icono: IconoEmbudo, permiso: 'conversaciones.ver' },
  { ruta: '/respuestas-rapidas', texto: config.textos.menu.respuestas, Icono: IconoRayo, permiso: 'respuestas.editar' },
  { ruta: '/canales', texto: config.textos.menu.canales, Icono: IconoCanales, permiso: 'canales.ver' },
  { ruta: '/reportes', texto: config.textos.menu.reportes, Icono: IconoGrafico, permiso: 'reportes.ver' },
  { ruta: '/primeros-pasos', texto: config.textos.menu.primerosPasos, Icono: IconoBandera, permiso: 'negocio.editar' },
  { ruta: '/asistente', texto: config.textos.menu.asistente, Icono: IconoChispa },
  { ruta: '/equipo', texto: config.textos.menu.equipo, Icono: IconoEquipo, permiso: 'equipo.ver' },
  { ruta: '/configuracion', texto: config.textos.menu.configuracion, Icono: IconoAjustes },
]

type Props = {
  /** En celular el menú se abre y se cierra; en computador siempre está visible. */
  abierto: boolean
  onCerrar: () => void
}

export function MenuLateral({ abierto, onCerrar }: Props) {
  const { usuario } = useAuth()
  const { negocio, negocios, puede, cambiarNegocio } = useNegocio()
  const nombre = (usuario?.user_metadata?.nombre as string | undefined) || usuario?.email || ''
  const inicial = nombre.charAt(0).toUpperCase()

  return (
    <aside
      className={`fixed inset-y-0 left-0 z-40 flex w-72 flex-col bg-menu text-menu-texto transition-transform duration-300 ease-out lg:w-64 lg:translate-x-0 ${
        abierto ? 'translate-x-0' : '-translate-x-full'
      }`}
    >
      {/* Logo */}
      <div className="flex h-20 items-center justify-between gap-2 px-6">
        <Logo className="min-w-0" />
        <button
          onClick={onCerrar}
          className="-mr-2 rounded-full p-2 text-menu-texto/60 hover:bg-menu-texto/5 hover:text-menu-texto lg:hidden"
          aria-label="Cerrar menú"
        >
          <IconoCerrar className="size-5" />
        </button>
      </div>

      {/* Negocio activo (si pertenece a varios, aquí se cambia) */}
      <div className="px-4">
        <div className="rounded-control bg-menu-texto/5 px-4 py-3">
          {negocios.length > 1 ? (
            <label className="relative block">
              <span className="sr-only">Negocio activo</span>
              <select
                value={negocio.id}
                onChange={(e) => {
                  cambiarNegocio(e.target.value)
                  onCerrar()
                }}
                className="block w-full cursor-pointer appearance-none truncate bg-transparent pr-6 text-[15px] font-semibold text-menu-texto focus:outline-none"
              >
                {negocios.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.nombre} ({n.rol_nombre})
                  </option>
                ))}
              </select>
              <IconoFlechaAbajo className="pointer-events-none absolute top-1/2 right-0 size-4 -translate-y-1/2 text-menu-texto/50" />
            </label>
          ) : (
            <p className="truncate text-[15px] font-semibold">{negocio.nombre}</p>
          )}
          <p className="truncate text-[13px] text-menu-texto/55">{negocio.rol_nombre}</p>
        </div>
      </div>

      {/* Opciones */}
      <nav className="flex-1 space-y-0.5 overflow-y-auto px-4 py-6">
        {opciones.filter((o) => !o.permiso || puede(o.permiso)).map(({ ruta, texto, Icono }) => (
          <NavLink
            key={ruta}
            to={ruta}
            end={ruta === '/'}
            onClick={onCerrar}
            className={({ isActive }) =>
              `flex items-center gap-3 rounded-control px-3 py-2.5 text-[15px] font-medium transition-colors ${
                isActive
                  ? 'bg-primario/10 text-primario'
                  : 'text-menu-texto/75 hover:bg-menu-texto/5 hover:text-menu-texto'
              }`
            }
          >
            <Icono />
            {texto}
          </NavLink>
        ))}
      </nav>

      {/* Usuario y cerrar sesión */}
      <div className="space-y-0.5 p-4">
        <div className="flex items-center gap-3 px-3 py-2">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primario/10 text-sm font-semibold text-primario">
            {inicial}
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{nombre}</p>
            {usuario?.email !== nombre && (
              <p className="truncate text-xs text-menu-texto/55">{usuario?.email}</p>
            )}
          </div>
        </div>
        <button
          onClick={cerrarSesion}
          className="flex w-full items-center gap-3 rounded-control px-3 py-2.5 text-[15px] font-medium text-menu-texto/75 transition-colors hover:bg-menu-texto/5 hover:text-menu-texto"
        >
          <IconoSalir />
          {config.textos.menu.cerrarSesion}
        </button>
      </div>
    </aside>
  )
}
