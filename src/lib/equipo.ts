import { FunctionsHttpError, type PostgrestError } from '@supabase/supabase-js'
import { cargarNombresDeRoles, conNombreDeRol, conTextosDeRol, textoConNombresDeRol } from './roles'
import { supabase } from './supabase'
import type { Invitacion, InvitacionRecibida, MiembroEquipo, Rol } from './tipos'

/**
 * Funciones del equipo: invitar, cambiar roles, activar/desactivar,
 * aceptar invitaciones y crear negocios.
 *
 * Todas las reglas (quién puede hacer qué) se validan en la base de datos
 * (supabase/migrations). Si alguien no tiene permiso, la base de datos
 * responde con un error en español y aquí lo mostramos tal cual.
 */

/** Convierte un error de Supabase en un mensaje para mostrar. */
function mensaje(error: PostgrestError | null) {
  if (!error) return ''
  // Los errores que lanzan nuestras funciones SQL ya vienen en español (código P0001 o 42501).
  if (error.code === 'P0001' || error.code === '42501') return error.message
  return 'Ocurrió un error. Inténtalo de nuevo.'
}

function revisar(error: PostgrestError | null) {
  if (error) throw new Error(mensaje(error))
}

export async function listarRoles(): Promise<Rol[]> {
  const { data, error } = await supabase.from('roles').select('*').order('orden')
  revisar(error)
  // Nombre y descripción de cada rol: los de config.ts (lib/roles.ts)
  return ((data ?? []) as Rol[]).map(conTextosDeRol)
}

export async function listarEquipo(negocioId: string): Promise<MiembroEquipo[]> {
  const { data, error } = await supabase.rpc('listar_equipo', { p_negocio: negocioId })
  revisar(error)
  return ((data ?? []) as MiembroEquipo[]).map(conNombreDeRol)
}

export async function listarInvitacionesPendientes(negocioId: string): Promise<Invitacion[]> {
  const { data, error } = await supabase
    .from('invitaciones')
    .select('*')
    .eq('negocio_id', negocioId)
    .eq('estado', 'pendiente')
    .order('creado_en', { ascending: false })
  revisar(error)
  return data ?? []
}

/**
 * Invita a alguien por correo. Usa la función del servidor `invitar-miembro`,
 * que crea la invitación y envía el correo.
 * Devuelve `true` si se envió un correo, `false` si la persona ya tenía cuenta
 * (en ese caso el aviso le llega en la campana de la app).
 */
export async function invitar(negocioId: string, email: string, rol: string): Promise<boolean> {
  const { data, error } = await supabase.functions.invoke<{ correoEnviado: boolean }>('invitar-miembro', {
    body: { negocio_id: negocioId, email, rol },
  })
  if (error) {
    if (error instanceof FunctionsHttpError) {
      const respuesta: Response = error.context
      const cuerpo = await respuesta.json().catch(() => null)
      throw new Error(typeof cuerpo?.error === 'string' ? cuerpo.error : 'No se pudo enviar la invitación.')
    }
    throw new Error('No se pudo conectar con la función de invitaciones. ¿Ya la publicaste en Supabase?')
  }
  return Boolean(data?.correoEnviado)
}

export async function cancelarInvitacion(invitacionId: string) {
  const { error } = await supabase.rpc('cancelar_invitacion', { p_invitacion: invitacionId })
  revisar(error)
}

export async function cambiarRol(miembroId: number, rol: string) {
  const { error } = await supabase.rpc('cambiar_rol_miembro', { p_miembro: miembroId, p_rol: rol })
  revisar(error)
}

export async function cambiarEstado(miembroId: number, activo: boolean) {
  const { error } = await supabase.rpc('cambiar_estado_miembro', { p_miembro: miembroId, p_activo: activo })
  revisar(error)
}

/** Invitaciones que recibió el usuario actual. */
export async function misInvitaciones(): Promise<InvitacionRecibida[]> {
  const { data, error } = await supabase.rpc('mis_invitaciones')
  revisar(error)
  await cargarNombresDeRoles()
  return ((data ?? []) as InvitacionRecibida[]).map((i) => ({ ...i, rol_nombre: textoConNombresDeRol(i.rol_nombre) }))
}

/** Acepta una invitación. Devuelve el id del negocio al que entró. */
export async function aceptarInvitacion(invitacionId: string): Promise<string> {
  const { data, error } = await supabase.rpc('aceptar_invitacion', { p_invitacion: invitacionId })
  revisar(error)
  return data as string
}

export async function rechazarInvitacion(invitacionId: string) {
  const { error } = await supabase.rpc('rechazar_invitacion', { p_invitacion: invitacionId })
  revisar(error)
}

/** Acepta todas las invitaciones pendientes (pantalla de bienvenida). */
export async function aceptarInvitacionesPendientes(): Promise<number> {
  const { data, error } = await supabase.rpc('aceptar_invitaciones_pendientes')
  revisar(error)
  return (data as number) ?? 0
}

/** Crea un negocio nuevo con el usuario actual como Dueño. Devuelve su id. */
export async function crearNegocio(nombre: string): Promise<string> {
  const { data, error } = await supabase.rpc('crear_negocio', { p_nombre: nombre })
  revisar(error)
  return data as string
}

/** Cambia el nombre del negocio (requiere el permiso negocio.editar). */
export async function renombrarNegocio(negocioId: string, nombre: string) {
  const { data, error } = await supabase
    .from('negocios')
    .update({ nombre: nombre.trim() })
    .eq('id', negocioId)
    .select('id')
  revisar(error)
  if (!data?.length) throw new Error('No tienes permiso para cambiar el nombre del negocio.')
}
