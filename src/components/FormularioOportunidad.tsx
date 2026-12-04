import { useState, type FormEvent } from 'react'
import { config } from '../config'
import { useAuth } from '../lib/auth'
import { useBandeja } from '../lib/bandeja'
import { crearOportunidad, guardarOportunidad, type DatosOportunidad } from '../lib/crm'
import { useNegocio } from '../lib/negocio'
import type { Etapa, Oportunidad } from '../lib/tipos'
import { AreaTexto } from './AreaTexto'
import { Aviso } from './Aviso'
import { Boton } from './Boton'
import { Campo } from './Campo'
import { Modal } from './Modal'
import { Selector } from './Selector'

type Props = {
  /** Oportunidad a editar. Si no se pasa, se crea una nueva. */
  oportunidad?: Oportunidad
  /** Para crear: el contacto y la conversación de donde nace. */
  contactoId?: number
  conversacionId?: number | null
  nombreContacto?: string
  onCerrar: () => void
  onGuardada: (oportunidad: Oportunidad) => void
}

const ETAPAS: Etapa[] = ['nueva', 'contactado', 'propuesta', 'ganada', 'perdida']

/**
 * Ventana para crear o editar una oportunidad.
 * Reglas (también las exige la base de datos): la próxima acción es obligatoria,
 * Ganada exige el monto final y Perdida exige el motivo.
 */
export function FormularioOportunidad({ oportunidad, contactoId, conversacionId = null, nombreContacto, onCerrar, onGuardada }: Props) {
  const textos = config.textos.oportunidades
  const { usuario } = useAuth()
  const { negocio, puede } = useNegocio()
  const { agentes } = useBandeja()
  const [titulo, setTitulo] = useState(oportunidad?.titulo ?? '')
  const [etapa, setEtapa] = useState<Etapa>(oportunidad?.etapa ?? 'nueva')
  const [monto, setMonto] = useState(oportunidad ? String(oportunidad.monto_estimado) : '')
  const [montoFinal, setMontoFinal] = useState(oportunidad?.monto_final != null ? String(oportunidad.monto_final) : '')
  const [motivo, setMotivo] = useState(oportunidad?.motivo_perdida ?? '')
  const [accion, setAccion] = useState(oportunidad?.proxima_accion ?? '')
  const [fecha, setFecha] = useState(oportunidad?.fecha_proxima_accion ?? '')
  const [agente, setAgente] = useState(oportunidad?.agente_id ?? usuario?.id ?? '')
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')

  async function guardar(e: FormEvent) {
    e.preventDefault()
    setError('')
    // Reglas del embudo (se revisan aquí para explicar bien, y otra vez en la base de datos)
    if (!titulo.trim()) return setError(textos.faltaTitulo)
    if (!accion.trim()) return setError(textos.faltaAccion)
    if (etapa === 'ganada' && montoFinal.trim() === '') return setError(textos.faltaMonto)
    if (etapa === 'perdida' && !motivo.trim()) return setError(textos.faltaMotivo)

    const datos: DatosOportunidad = {
      titulo: titulo.trim(),
      etapa,
      monto_estimado: Number(monto) || 0,
      monto_final: etapa === 'ganada' ? Number(montoFinal) || 0 : oportunidad?.monto_final ?? null,
      motivo_perdida: etapa === 'perdida' ? motivo.trim() : oportunidad?.motivo_perdida ?? null,
      agente_id: agente,
      proxima_accion: accion.trim(),
      fecha_proxima_accion: fecha || null,
    }

    setGuardando(true)
    try {
      const guardada = oportunidad
        ? await guardarOportunidad(oportunidad.id, datos)
        : await crearOportunidad(negocio.id, contactoId!, conversacionId, datos)
      onGuardada(guardada)
    } catch (err) {
      setError((err as Error).message)
      setGuardando(false)
    }
  }

  // El Dueño puede elegir a quién le toca; el Agente crea las suyas
  const eligeAgente = puede('conversaciones.todas')

  return (
    <Modal
      titulo={oportunidad ? textos.editar : textos.nueva}
      descripcion={nombreContacto ?? oportunidad?.contacto?.nombre}
      onCerrar={onCerrar}
    >
      <form onSubmit={guardar} className="space-y-4" noValidate>
        {error && <Aviso tipo="error">{error}</Aviso>}
        <Campo etiqueta={textos.campoTitulo} value={titulo} onChange={(e) => setTitulo(e.target.value)} maxLength={160} autoFocus={!oportunidad} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Campo
            etiqueta={`${textos.campoMonto} (${config.region.moneda})`}
            type="number" inputMode="decimal" min={0} step="0.01"
            value={monto} onChange={(e) => setMonto(e.target.value)}
          />
          {oportunidad && (
            <Selector
              etiqueta={textos.campoEtapa}
              value={etapa}
              onChange={(e) => setEtapa(e.target.value as Etapa)}
              opciones={ETAPAS.map((valor) => ({ valor, texto: config.textos.etapas[valor] }))}
            />
          )}
        </div>
        {etapa === 'ganada' && (
          <Campo
            etiqueta={`${textos.campoMontoFinal} (${config.region.moneda})`}
            type="number" inputMode="decimal" min={0} step="0.01"
            value={montoFinal} onChange={(e) => setMontoFinal(e.target.value)}
            ayuda="Obligatorio para marcarla como Ganada."
          />
        )}
        {etapa === 'perdida' && (
          <AreaTexto
            etiqueta={textos.campoMotivo} value={motivo} onChange={(e) => setMotivo(e.target.value)}
            maxLength={500} rows={2} ayuda="Obligatorio para marcarla como Perdida."
          />
        )}
        <Campo
          etiqueta={textos.campoAccion} value={accion} onChange={(e) => setAccion(e.target.value)} maxLength={300}
          placeholder="Ej: Enviar la cotización" ayuda="Obligatoria: qué hay que hacer para que avance."
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Campo etiqueta={textos.campoFecha} type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
          {eligeAgente && (
            <Selector
              etiqueta={textos.campoAgente}
              value={agente}
              onChange={(e) => setAgente(e.target.value)}
              opciones={agentes.filter((a) => a.activo || a.usuario_id === agente).map((a) => ({ valor: a.usuario_id, texto: a.nombre }))}
            />
          )}
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Boton type="button" variante="secundario" onClick={onCerrar}>
            Cancelar
          </Boton>
          <Boton type="submit" cargando={guardando}>
            Guardar
          </Boton>
        </div>
      </form>
    </Modal>
  )
}
