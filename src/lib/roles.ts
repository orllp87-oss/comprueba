import { config } from '../config'
import { supabase } from './supabase'

/**
 * Nombres de los roles que se ven en la app.
 *
 * La base de datos guarda cada rol con una clave (ej. 'profesional') y un nombre
 * de respaldo. El nombre que se muestra sale de `config.ts -> roles`; si un rol
 * no está ahí, se usa el de la base de datos.
 */

type TextosRol = { nombre: string; descripcion?: string }
const rolesDeConfig: Partial<Record<string, TextosRol>> = config.roles

/** Nombre del rol para mostrar. */
export function nombreDelRol(clave: string, nombreBase: string) {
  return rolesDeConfig[clave]?.nombre ?? nombreBase
}

/** Filas que traen la clave del rol (`rol`) y su nombre (`rol_nombre`): ej. negocios y equipo. */
export function conNombreDeRol<T extends { rol: string; rol_nombre: string }>(fila: T): T {
  return { ...fila, rol_nombre: nombreDelRol(fila.rol, fila.rol_nombre) }
}

/** Rol de la tabla `roles` con el nombre y la descripción de config.ts. */
export function conTextosDeRol<T extends { clave: string; nombre: string; descripcion: string | null }>(rol: T): T {
  const propio = rolesDeConfig[rol.clave]
  return { ...rol, nombre: propio?.nombre ?? rol.nombre, descripcion: propio?.descripcion ?? rol.descripcion }
}

// ---------------------------------------------------------------
// Textos que arma la base de datos con el nombre del rol
// (ej. el aviso "Ahora eres Profesional en..."): ahí se cambia el
// nombre de respaldo por el de config.ts.
// ---------------------------------------------------------------

let cambios: { patron: RegExp; nombre: string }[] = []
let cargando: Promise<void> | null = null

/** Escapa un texto para usarlo dentro de una expresión regular. */
const escapar = (texto: string) => texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Lee una sola vez los nombres de respaldo de la base de datos (necesita sesión iniciada). */
export function cargarNombresDeRoles() {
  cargando ??= Promise.resolve(supabase.from('roles').select('clave, nombre')).then(({ data, error }) => {
    if (error || !data?.length) {
      cargando = null // se vuelve a intentar la próxima vez
      return
    }
    cambios = (data as { clave: string; nombre: string }[]).flatMap((rol) => {
      const nombre = rolesDeConfig[rol.clave]?.nombre
      if (!nombre || nombre === rol.nombre) return []
      // Palabra completa (también con tildes y ñ): "Profesional" sí, "Profesionales" no
      return [{ patron: new RegExp(`(?<![\\p{L}\\p{N}])${escapar(rol.nombre)}(?![\\p{L}\\p{N}])`, 'gu'), nombre }]
    })
  })
  return cargando
}

/** Cambia en un texto los nombres de rol de la base de datos por los de config.ts. */
export function textoConNombresDeRol(texto: string) {
  return cambios.reduce((resultado, { patron, nombre }) => resultado.replace(patron, nombre), texto)
}

/** Aviso de la campana con los nombres de rol de config.ts. */
export function avisoConNombresDeRol<T extends { titulo: string; mensaje: string | null }>(aviso: T): T {
  return {
    ...aviso,
    titulo: textoConNombresDeRol(aviso.titulo),
    mensaje: aviso.mensaje === null ? null : textoConNombresDeRol(aviso.mensaje),
  }
}
