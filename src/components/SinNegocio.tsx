import { useState, type FormEvent } from 'react'
import { config } from '../config'
import { cerrarSesion } from '../lib/auth'
import { crearNegocio } from '../lib/equipo'
import { Aviso } from './Aviso'
import { Boton } from './Boton'
import { Campo } from './Campo'
import { InvitacionesPendientes } from './InvitacionesPendientes'
import { Logo } from './Logo'
import { Tarjeta } from './Tarjeta'

type Props = {
  /** Se llama cuando ya tiene un negocio (creado o por invitación aceptada). */
  onListo: (negocioId: string) => void
}

/**
 * Pantalla para quien no pertenece a ningún negocio: por ejemplo, alguien
 * a quien desactivaron, o que llegó por invitación y la invitación se canceló.
 * Puede aceptar una invitación pendiente o crear su propio negocio.
 */
export function SinNegocio({ onListo }: Props) {
  const textos = config.textos.sinNegocio
  const [nombre, setNombre] = useState('')
  const [creando, setCreando] = useState(false)
  const [error, setError] = useState('')

  async function crear(e: FormEvent) {
    e.preventDefault()
    setError('')
    setCreando(true)
    try {
      const negocioId = await crearNegocio(nombre)
      onListo(negocioId)
    } catch (err) {
      setError((err as Error).message)
      setCreando(false)
    }
  }

  return (
    <div className="flex min-h-dvh items-center justify-center bg-fondo px-4 py-10">
      <div className="w-full max-w-lg space-y-8">
        <div className="flex justify-center">
          <Logo className="text-tinta" />
        </div>
        <Tarjeta titulo={textos.titulo} descripcion={textos.descripcion}>
          <div className="space-y-6">
            <InvitacionesPendientes onAceptada={onListo} fondo="gris" />
            <form onSubmit={crear} className="space-y-4">
              {error && <Aviso tipo="error">{error}</Aviso>}
              <Campo
                etiqueta={textos.campoNegocio}
                value={nombre}
                onChange={(e) => setNombre(e.target.value)}
                required
                maxLength={120}
              />
              <Boton type="submit" cargando={creando} className="w-full">
                {textos.botonCrear}
              </Boton>
            </form>
          </div>
        </Tarjeta>
        <button
          onClick={cerrarSesion}
          className="mx-auto block rounded-full px-4 py-2 text-[15px] font-medium text-tinta-suave hover:bg-lavado hover:text-tinta"
        >
          {config.textos.menu.cerrarSesion}
        </button>
      </div>
    </div>
  )
}
