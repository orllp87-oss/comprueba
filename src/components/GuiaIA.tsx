import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import { config } from '../config'
import { estadoIA, leerAjustesIA, probarIA, type EstadoIA } from '../lib/crm'
import { useNegocio } from '../lib/negocio'
import { Aviso } from './Aviso'
import { Boton } from './Boton'
import { Codigo } from './Codigo'
import { Enlaces, Estado, Paso } from './GuiaZernio'
import { Tarjeta } from './Tarjeta'

const textos = config.textos.guiaIA

/** Con Supabase local la llave no va en "secrets": va en el archivo de variables de las funciones. */
const ES_LOCAL = /127\.0\.0\.1|localhost/.test(import.meta.env.VITE_SUPABASE_URL ?? '')

type Props = {
  /** En la pantalla Asistente IA no hace falta el botón que lleva a ella. */
  enAsistente?: boolean
  className?: string
}

/**
 * Paso a paso para conectar la IA (Anthropic u OpenAI). Solo el Dueño.
 * Cada paso muestra si ya está listo, según lo que responde el servidor.
 * La llave nunca se escribe aquí: se guarda en Supabase desde la terminal.
 */
export function GuiaIA({ enAsistente, className = 'lg:col-span-2' }: Props) {
  const { negocio } = useNegocio()
  const navigate = useNavigate()
  const [estado, setEstado] = useState<EstadoIA | null>(null)
  const [activa, setActiva] = useState<boolean | null>(null)
  const [probando, setProbando] = useState(false)
  const [prueba, setPrueba] = useState<{ ok: boolean; error?: string } | null>(null)

  useEffect(() => {
    setEstado(null)
    setPrueba(null)
    estadoIA().then(setEstado).catch(() => setEstado(null))
    leerAjustesIA(negocio.id).then((a) => setActiva(a.activa)).catch(() => setActiva(null))
  }, [negocio.id])

  async function probar() {
    setProbando(true)
    setPrueba(null)
    try {
      setPrueba(await probarIA(negocio.id))
    } catch (err) {
      setPrueba({ ok: false, error: (err as Error).message })
    } finally {
      setProbando(false)
    }
  }

  const llaveLista = Boolean(estado?.llave_configurada)

  return (
    <Tarjeta titulo={textos.titulo} descripcion={textos.descripcion} className={className}>
      {estado && !llaveLista && !enAsistente && (
        <div className="mb-6">
          <Aviso tipo="error">{textos.faltaLlave}</Aviso>
        </div>
      )}
      {ES_LOCAL && <p className="mb-6 rounded-2xl bg-primario/5 px-5 py-3.5 text-[15px] leading-relaxed">{textos.avisoLocal}</p>}

      <ol className="space-y-8" data-guia="ia">
        <Paso numero={1} titulo={textos.pasos.llave.titulo}>
          <p>{textos.pasos.llave.texto}</p>
          <Enlaces
            enlaces={[
              { texto: textos.pasos.llave.enlaceAnthropic, url: 'https://console.anthropic.com/settings/keys' },
              { texto: textos.pasos.llave.enlaceOpenAI, url: 'https://platform.openai.com/api-keys' },
            ]}
          />
        </Paso>

        <Paso numero={2} titulo={textos.pasos.secreto.titulo} listo={llaveLista}>
          <p>{textos.pasos.secreto.texto}</p>
          <Codigo texto={'npx supabase secrets set ANTHROPIC_API_KEY=tu-llave-de-anthropic\nnpx supabase functions deploy'} />
          <p>{textos.pasos.secreto.openai}</p>
          <Codigo texto={'npx supabase secrets set OPENAI_API_KEY=tu-llave-de-openai'} />
          <p>{textos.pasos.secreto.ayuda}</p>
          {estado && (
            <ul className="space-y-1">
              <Estado
                bien={llaveLista}
                texto={llaveLista && estado.proveedor ? `${textos.pasos.secreto.bien} ${textos.proveedores[estado.proveedor]}.` : textos.pasos.secreto.falta}
              />
              {llaveLista && <Estado bien={estado.audios} texto={estado.audios ? textos.pasos.secreto.audiosBien : textos.pasos.secreto.audiosFalta} />}
            </ul>
          )}
        </Paso>

        <Paso numero={3} titulo={textos.pasos.prueba.titulo} listo={Boolean(prueba?.ok)}>
          <p>{textos.pasos.prueba.texto}</p>
          <Boton variante="secundario" tamano="chico" onClick={probar} cargando={probando} disabled={!llaveLista}>
            {textos.pasos.prueba.boton}
          </Boton>
          {prueba && <ul><Estado bien={prueba.ok} texto={prueba.ok ? textos.pasos.prueba.bien : prueba.error ?? ''} /></ul>}
        </Paso>

        <Paso numero={4} titulo={textos.pasos.encender.titulo} listo={Boolean(activa)}>
          <p>{textos.pasos.encender.texto}</p>
          {!enAsistente && (
            <Boton variante="secundario" tamano="chico" onClick={() => navigate('/asistente')}>
              {textos.pasos.encender.boton}
            </Boton>
          )}
          {activa !== null && <ul><Estado bien={activa} texto={activa ? textos.pasos.encender.bien : textos.pasos.encender.falta} /></ul>}
        </Paso>
      </ol>
    </Tarjeta>
  )
}
