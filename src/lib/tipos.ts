/**
 * Forma de los datos que vienen de la base de datos.
 * Deben coincidir con las tablas de supabase/migrations.
 */

export type Perfil = {
  id: string
  nombre: string | null
  telefono: string | null
  creado_en: string
  actualizado_en: string
}

export type Producto = {
  id: number
  negocio_id: string
  nombre: string
  descripcion: string | null
  categoria: string | null
  precio: number
  stock: number
  activo: boolean
  creado_en: string
}

// ---------------------------------------------------------------
// Multiusuario
// ---------------------------------------------------------------

/** Un negocio del usuario actual, con su rol y permisos (función mis_negocios). */
export type NegocioDelUsuario = {
  id: string
  nombre: string
  rol: string
  rol_nombre: string
  permisos: string[]
}

/** Rol disponible (tabla roles). */
export type Rol = {
  clave: string
  nombre: string
  descripcion: string | null
  orden: number
}

/** Persona del equipo (función listar_equipo). */
export type MiembroEquipo = {
  miembro_id: number
  usuario_id: string
  nombre: string | null
  email: string
  rol: string
  rol_nombre: string
  activo: boolean
  es_yo: boolean
  creado_en: string
}

/** Invitación enviada (tabla invitaciones). */
export type Invitacion = {
  id: string
  negocio_id: string
  email: string
  rol: string
  estado: 'pendiente' | 'aceptada' | 'rechazada' | 'cancelada'
  creado_en: string
  expira_en: string
}

/** Invitación recibida por el usuario actual (función mis_invitaciones). */
export type InvitacionRecibida = {
  id: string
  negocio_id: string
  negocio_nombre: string
  rol_nombre: string
  invitado_por_nombre: string
  creado_en: string
}

/** Aviso de la campana (tabla notificaciones). */
export type Notificacion = {
  id: number
  usuario_id: string
  negocio_id: string | null
  titulo: string
  mensaje: string | null
  enlace: string | null
  leida: boolean
  creado_en: string
}
