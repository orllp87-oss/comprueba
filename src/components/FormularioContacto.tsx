import { useState, type FormEvent } from 'react'
import { guardarContacto } from '../lib/crm'
import type { Contacto } from '../lib/tipos'
import { AreaTexto } from './AreaTexto'
import { Aviso } from './Aviso'
import { Boton } from './Boton'
import { Campo } from './Campo'

type Props = {
  contacto: Contacto
  onGuardado: (contacto: Contacto) => void
  /** Si se pasa, se muestra el botón Cancelar (cuando va dentro de una ventana). */
  onCancelar?: () => void
}

/** Formulario con los datos de un contacto: nombre, teléfono, correo y notas. */
export function FormularioContacto({ contacto, onGuardado, onCancelar }: Props) {
  const [nombre, setNombre] = useState(contacto.nombre)
  const [telefono, setTelefono] = useState(contacto.telefono ?? '')
  const [email, setEmail] = useState(contacto.email ?? '')
  const [notas, setNotas] = useState(contacto.notas ?? '')
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')

  async function guardar(e: FormEvent) {
    e.preventDefault()
    if (!nombre.trim()) return setError('Escribe el nombre del contacto.')
    setError('')
    setGuardando(true)
    try {
      onGuardado(await guardarContacto(contacto.id, { nombre, telefono, email, notas }))
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setGuardando(false)
    }
  }

  return (
    <form onSubmit={guardar} className="space-y-4" noValidate>
      {error && <Aviso tipo="error">{error}</Aviso>}
      <Campo etiqueta="Nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={200} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Campo etiqueta="Teléfono" type="tel" value={telefono} onChange={(e) => setTelefono(e.target.value)} maxLength={40} />
        <Campo etiqueta="Correo" type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={254} />
      </div>
      <AreaTexto etiqueta="Notas" value={notas} onChange={(e) => setNotas(e.target.value)} maxLength={4000} rows={3} />
      <div className="flex justify-end gap-2">
        {onCancelar && (
          <Boton type="button" variante="secundario" onClick={onCancelar}>
            Cancelar
          </Boton>
        )}
        <Boton type="submit" cargando={guardando}>
          Guardar
        </Boton>
      </div>
    </form>
  )
}
