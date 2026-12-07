import type { ReactNode } from 'react'
import { Navigate, Outlet } from 'react-router'
import { useAuth } from '../lib/auth'
import { ContextoNegocio, useNegocio, useNegociosDelUsuario, type EstadoNegocio } from '../lib/negocio'
import { Aviso } from './Aviso'
import { Cargando } from './Cargando'
import { SinNegocio } from './SinNegocio'

/** Pantallas que requieren sesión. Si no hay sesión, manda al login. */
export function RutaProtegida() {
  const { sesion, cargando } = useAuth()
  if (cargando) return <Cargando />
  if (!sesion) return <Navigate to="/login" replace />
  return <Outlet />
}

/** Pantallas solo para visitantes (login y registro). Si ya hay sesión, manda al panel. */
export function RutaInvitado() {
  const { sesion, cargando } = useAuth()
  if (cargando) return <Cargando />
  if (sesion) return <Navigate to="/" replace />
  return <Outlet />
}

/**
 * Pantallas que trabajan con un negocio (va dentro de RutaProtegida).
 * Carga los negocios del usuario y deja disponible useNegocio().
 * Si no pertenece a ningún negocio, muestra la pantalla para aceptar
 * una invitación o crear su propio negocio.
 */
export function RutaNegocio() {
  const { negocios, activoId, error, recargar, cambiarNegocio } = useNegociosDelUsuario()

  if (error) {
    return (
      <div className="mx-auto max-w-lg p-6">
        <Aviso tipo="error">{error}</Aviso>
      </div>
    )
  }
  if (negocios === null) return <Cargando />
  if (negocios.length === 0) return <SinNegocio onListo={(id) => recargar(id)} />

  const negocio = negocios.find((n) => n.id === activoId) ?? negocios[0]
  const valor: EstadoNegocio = {
    negocio,
    negocios,
    puede: (permiso) => negocio.permisos.includes(permiso),
    cambiarNegocio,
    recargar,
  }

  return (
    <ContextoNegocio.Provider value={valor}>
      <Outlet />
    </ContextoNegocio.Provider>
  )
}

/**
 * Muestra el contenido solo si el rol tiene el permiso.
 * Ejemplo: <RequierePermiso permiso="equipo.ver"><Equipo /></RequierePermiso>
 */
export function RequierePermiso({ permiso, children }: { permiso: string; children: ReactNode }) {
  const { puede } = useNegocio()
  if (!puede(permiso)) {
    return (
      <Aviso tipo="info">
        No tienes acceso a esta sección. Pídele a quien administra el negocio que te dé el permiso.
      </Aviso>
    )
  }
  return <>{children}</>
}
