import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { AuthError, Session, User } from '@supabase/supabase-js'
import { supabase } from './supabase'

/**
 * Manejo del login con Supabase Auth.
 *
 * - <ProveedorAuth> envuelve la app y guarda la sesión del usuario.
 * - useAuth() te da el usuario actual desde cualquier pantalla.
 * - iniciarSesion / registrarse / cerrarSesion hacen cada acción.
 */

type EstadoAuth = {
  sesion: Session | null
  usuario: User | null
  /** `true` mientras revisamos si ya había una sesión abierta. */
  cargando: boolean
}

const ContextoAuth = createContext<EstadoAuth>({
  sesion: null,
  usuario: null,
  cargando: true,
})

export function ProveedorAuth({ children }: { children: ReactNode }) {
  const [sesion, setSesion] = useState<Session | null>(null)
  const [cargando, setCargando] = useState(true)

  useEffect(() => {
    // 1) ¿El usuario ya tenía la sesión abierta?
    supabase.auth.getSession().then(({ data }) => {
      setSesion(data.session)
      setCargando(false)
    })

    // 2) Escuchamos cambios: inicio de sesión, cierre, renovación...
    const { data } = supabase.auth.onAuthStateChange((_evento, nuevaSesion) => {
      setSesion(nuevaSesion)
    })

    return () => data.subscription.unsubscribe()
  }, [])

  return (
    <ContextoAuth.Provider value={{ sesion, usuario: sesion?.user ?? null, cargando }}>
      {children}
    </ContextoAuth.Provider>
  )
}

/** Devuelve la sesión y el usuario actual. */
export function useAuth() {
  return useContext(ContextoAuth)
}

// ---------------------------------------------------------------
// Acciones
// ---------------------------------------------------------------

export async function iniciarSesion(email: string, password: string) {
  const { error } = await supabase.auth.signInWithPassword({ email, password })
  if (error) throw new Error(traducirError(error))
}

/**
 * Crea una cuenta nueva. La base de datos le crea su negocio y lo deja como Dueño.
 * Devuelve `true` si el usuario debe confirmar su correo antes de entrar
 * (depende de la opción "Confirm email" de tu proyecto en Supabase).
 */
export async function registrarse(nombre: string, nombreNegocio: string, email: string, password: string) {
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      // `nombre` va a la tabla `perfiles` y `nombre_negocio` crea su negocio
      // (ver el trigger al_registrar_usuario en supabase/migrations)
      data: { nombre, nombre_negocio: nombreNegocio },
      // A dónde vuelve el usuario después de confirmar su correo
      emailRedirectTo: window.location.origin,
    },
  })
  if (error) throw new Error(traducirError(error))
  return !data.session
}

export async function cerrarSesion() {
  await supabase.auth.signOut()
}

export async function cambiarPassword(nuevaPassword: string) {
  const { error } = await supabase.auth.updateUser({ password: nuevaPassword })
  if (error) throw new Error(traducirError(error))
}

/** Convierte los errores de Supabase (en inglés) en mensajes claros en español. */
function traducirError(error: AuthError) {
  const mensajes: Record<string, string> = {
    invalid_credentials: 'Correo o contraseña incorrectos.',
    email_not_confirmed: 'Primero confirma tu correo. Revisa tu bandeja de entrada.',
    user_already_exists: 'Ya existe una cuenta con ese correo.',
    email_exists: 'Ya existe una cuenta con ese correo.',
    weak_password: 'La contraseña es muy débil. Usa al menos 8 caracteres.',
    same_password: 'La nueva contraseña debe ser distinta a la actual.',
    email_address_invalid: 'Ese correo no es válido.',
    over_email_send_rate_limit: 'Demasiados intentos. Espera unos minutos.',
    over_request_rate_limit: 'Demasiados intentos. Espera unos minutos.',
    signup_disabled: 'El registro de nuevas cuentas está desactivado.',
  }
  return (error.code && mensajes[error.code]) || 'Ocurrió un error. Inténtalo de nuevo.'
}
