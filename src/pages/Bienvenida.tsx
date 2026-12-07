import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router'
import { Aviso } from '../components/Aviso'
import { Boton } from '../components/Boton'
import { Campo } from '../components/Campo'
import { Logo } from '../components/Logo'
import { Tarjeta } from '../components/Tarjeta'
import { config } from '../config'
import { cambiarPassword, useAuth } from '../lib/auth'
import { aceptarInvitacionesPendientes } from '../lib/equipo'
import { supabase } from '../lib/supabase'

/**
 * Pantalla a la que llega una persona desde el correo de invitación.
 * Ya tiene la sesión abierta (el enlace del correo la inicia): aquí escribe
 * su nombre y crea su contraseña, y entra al negocio que la invitó.
 */
export function Bienvenida() {
  const textos = config.textos.bienvenida
  const navigate = useNavigate()
  const { usuario } = useAuth()
  const negocioQueInvita = usuario?.user_metadata?.negocio_nombre as string | undefined

  const [nombre, setNombre] = useState((usuario?.user_metadata?.nombre as string | undefined) ?? '')
  const [password, setPassword] = useState('')
  const [confirmacion, setConfirmacion] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')

  async function entrar(e: FormEvent) {
    e.preventDefault()
    if (!usuario) return
    setError('')
    if (password !== confirmacion) {
      setError('Las contraseñas no coinciden.')
      return
    }
    setGuardando(true)
    try {
      // 1) Contraseña y nombre
      await cambiarPassword(password)
      await supabase.auth.updateUser({ data: { nombre: nombre.trim() } })
      await supabase.from('perfiles').upsert({ id: usuario.id, nombre: nombre.trim() })
      // 2) Entra al negocio (o negocios) que lo invitaron
      await aceptarInvitacionesPendientes()
      navigate('/', { replace: true })
    } catch (err) {
      setError((err as Error).message)
      setGuardando(false)
    }
  }

  return (
    <div className="flex min-h-dvh items-center justify-center bg-fondo px-4 py-10">
      <div className="w-full max-w-md space-y-8">
        <div className="flex justify-center">
          <Logo className="text-tinta" />
        </div>
        <Tarjeta
          titulo={textos.titulo}
          descripcion={
            negocioQueInvita
              ? `Te invitaron a ${negocioQueInvita}. ${textos.descripcion}`
              : textos.descripcion
          }
        >
          <form onSubmit={entrar} className="space-y-4">
            {error && <Aviso tipo="error">{error}</Aviso>}
            <Campo etiqueta="Correo electrónico" value={usuario?.email ?? ''} disabled />
            <Campo
              etiqueta="Tu nombre"
              autoComplete="name"
              required
              maxLength={100}
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
            />
            <Campo
              etiqueta="Contraseña"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              ayuda="Mínimo 8 caracteres."
            />
            <Campo
              etiqueta="Repite la contraseña"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              value={confirmacion}
              onChange={(e) => setConfirmacion(e.target.value)}
            />
            <Boton type="submit" cargando={guardando} className="w-full">
              {textos.boton}
            </Boton>
          </form>
        </Tarjeta>
      </div>
    </div>
  )
}
