import { useEffect, useState } from 'react'
import { aceptarInvitacion, misInvitaciones, rechazarInvitacion } from '../lib/equipo'
import { formatearFecha } from '../lib/formato'
import type { InvitacionRecibida } from '../lib/tipos'
import { Aviso } from './Aviso'
import { Boton } from './Boton'

type Props = {
  /** Se llama después de aceptar, con el id del negocio al que entró. */
  onAceptada: (negocioId: string) => void
  /** "gris" cuando va dentro de una tarjeta blanca. */
  fondo?: 'blanco' | 'gris'
}

/**
 * Invitaciones que recibió el usuario (de negocios donde todavía no está).
 * No muestra nada si no tiene invitaciones pendientes.
 */
export function InvitacionesPendientes({ onAceptada, fondo = 'blanco' }: Props) {
  const [invitaciones, setInvitaciones] = useState<InvitacionRecibida[]>([])
  const [ocupado, setOcupado] = useState<string | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    misInvitaciones()
      .then(setInvitaciones)
      .catch(() => setInvitaciones([]))
  }, [])

  async function responder(invitacion: InvitacionRecibida, aceptar: boolean) {
    setOcupado(invitacion.id)
    setError('')
    try {
      if (aceptar) {
        const negocioId = await aceptarInvitacion(invitacion.id)
        onAceptada(negocioId)
      } else {
        await rechazarInvitacion(invitacion.id)
      }
      setInvitaciones((lista) => lista.filter((i) => i.id !== invitacion.id))
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setOcupado(null)
    }
  }

  if (invitaciones.length === 0) return null

  return (
    <div className="space-y-3">
      {error && <Aviso tipo="error">{error}</Aviso>}
      {invitaciones.map((inv) => (
        <div
          key={inv.id}
          className={`flex flex-col gap-4 rounded-tarjeta p-6 sm:flex-row sm:items-center sm:justify-between sm:p-7 ${fondo === 'gris' ? 'bg-lienzo' : 'bg-white'}`}
        >
          <div className="flex min-w-0 items-start gap-4">
            <span className="mt-1.5 size-2.5 shrink-0 rounded-full bg-primario" aria-hidden="true" />
            <div className="min-w-0">
              <p className="text-[17px] font-semibold tracking-tight">Te invitaron a {inv.negocio_nombre}</p>
              <p className="mt-1 text-[15px] text-tinta-suave">
                {inv.invitado_por_nombre} te invitó como {inv.rol_nombre} el {formatearFecha(inv.creado_en)}.
              </p>
            </div>
          </div>
          <div className="flex shrink-0 gap-2 sm:pl-4">
            <Boton
              variante="secundario"
              onClick={() => responder(inv, false)}
              disabled={ocupado !== null}
            >
              Rechazar
            </Boton>
            <Boton onClick={() => responder(inv, true)} cargando={ocupado === inv.id}>
              Aceptar
            </Boton>
          </div>
        </div>
      ))}
    </div>
  )
}
