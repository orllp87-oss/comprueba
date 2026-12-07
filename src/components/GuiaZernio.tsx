import { useEffect, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { config } from '../config'
import { estadoZernio, listarCanales } from '../lib/crm'
import { useNegocio } from '../lib/negocio'
import type { EstadoZernio } from '../lib/tipos'
import { Boton } from './Boton'
import { IconoCheck, IconoCopiar } from './Iconos'
import { Tarjeta } from './Tarjeta'

const textos = config.textos.guiaZernio

/** Dirección del webhook: la de tu proyecto de Supabase (la misma del archivo .env). */
const BASE = (import.meta.env.VITE_SUPABASE_URL ?? '').replace(/\/+$/, '')
const URL_WEBHOOK = `${BASE}/functions/v1/zernio-webhook`
const URL_RESPALDO = `${BASE}/functions/v1/zernio-respaldo`
/** Zernio solo puede avisar a una dirección pública: con Supabase local el webhook no llega. */
const ES_LOCAL = /127\.0\.0\.1|localhost/.test(BASE)

/**
 * Paso a paso para conectar el CRM con Zernio (pantalla Configuración, solo el Dueño).
 * Cada paso muestra si ya está listo, según lo que responde el servidor.
 * Las llaves nunca se escriben aquí: se guardan en Supabase desde la terminal.
 */
export function GuiaZernio() {
  const { negocio } = useNegocio()
  const navigate = useNavigate()
  const [zernio, setZernio] = useState<EstadoZernio | null>(null)
  const [canalesReales, setCanalesReales] = useState<number | null>(null)

  useEffect(() => {
    setZernio(null)
    setCanalesReales(null)
    estadoZernio(negocio.id).then(setZernio).catch(() => setZernio(null))
    listarCanales(negocio.id)
      .then((canales) => setCanalesReales(canales.filter((c) => !c.es_demo && c.estado === 'conectado').length))
      .catch(() => setCanalesReales(null))
  }, [negocio.id])

  const llaveLista = Boolean(zernio?.llave_configurada && zernio.api.ok)
  const secretosListos = Boolean(zernio?.secreto_webhook_configurado)
  const webhookListo = Boolean(zernio?.integracion.ultimo_evento_en)
  const canalesListos = (canalesReales ?? 0) > 0
  const respaldoListo = Boolean(zernio?.respaldo_configurado && zernio.integracion.ultima_sincronizacion_en)

  return (
    <Tarjeta titulo={textos.titulo} descripcion={textos.descripcion} className="lg:col-span-2">
      {ES_LOCAL && <p className="mb-6 rounded-2xl bg-primario/5 px-5 py-3.5 text-[15px] leading-relaxed">{textos.avisoLocal}</p>}

      <ol className="space-y-8">
        <Paso numero={1} titulo={textos.pasos.cuenta.titulo}>
          <p>{textos.pasos.cuenta.texto}</p>
          <Enlaces enlaces={[{ texto: textos.pasos.cuenta.enlaceCuenta, url: 'https://zernio.com' }, { texto: textos.pasos.cuenta.enlaceLlave, url: 'https://zernio.com/dashboard/api-keys' }]} />
        </Paso>

        <Paso numero={2} titulo={textos.pasos.secretos.titulo} listo={llaveLista && secretosListos}>
          <p>{textos.pasos.secretos.texto}</p>
          <Codigo texto={'npx supabase secrets set ZERNIO_API_KEY=sk_tu_llave ZERNIO_WEBHOOK_SECRET=tu_secreto_del_webhook CRON_SECRET=tu_secreto_del_respaldo\nnpx supabase functions deploy'} />
          <p>{textos.pasos.secretos.ayuda}</p>
          {zernio && (
            <ul className="space-y-1">
              <Estado bien={llaveLista} texto={llaveLista ? textos.pasos.secretos.llaveBien : zernio.llave_configurada ? `${textos.pasos.secretos.llaveFalla} ${zernio.api.error ?? ''}` : textos.pasos.secretos.llaveFalta} />
              <Estado bien={secretosListos} texto={secretosListos ? textos.pasos.secretos.secretoBien : textos.pasos.secretos.secretoFalta} />
            </ul>
          )}
        </Paso>

        <Paso numero={3} titulo={textos.pasos.webhook.titulo} listo={webhookListo}>
          <p>{textos.pasos.webhook.texto}</p>
          <Codigo texto={URL_WEBHOOK} />
          <p>{textos.pasos.webhook.secreto}</p>
          <p>{textos.pasos.webhook.eventos}</p>
          <Codigo texto={'message.received, message.sent, message.delivered, message.read, message.failed, conversation.started, reaction.received, account.connected, account.disconnected'} />
          <Enlaces enlaces={[{ texto: textos.pasos.webhook.enlace, url: 'https://zernio.com/dashboard/webhooks' }]} />
          {zernio && <ul><Estado bien={webhookListo} texto={webhookListo ? textos.pasos.webhook.bien : textos.pasos.webhook.falta} /></ul>}
        </Paso>

        <Paso numero={4} titulo={textos.pasos.canales.titulo} listo={canalesListos}>
          <p>{textos.pasos.canales.texto}</p>
          <Boton variante="secundario" tamano="chico" onClick={() => navigate('/canales')}>{textos.pasos.canales.boton}</Boton>
          {canalesReales !== null && <ul><Estado bien={canalesListos} texto={canalesListos ? `${textos.pasos.canales.bien} ${canalesReales}` : textos.pasos.canales.falta} /></ul>}
        </Paso>

        <Paso numero={5} titulo={textos.pasos.respaldo.titulo} listo={respaldoListo}>
          <p>{textos.pasos.respaldo.texto}</p>
          <Codigo texto={`select vault.create_secret('${URL_RESPALDO}', 'respaldo_url');\nselect vault.create_secret('tu_secreto_del_respaldo', 'respaldo_secreto');`} />
          <p>{textos.pasos.respaldo.ayuda}</p>
          {zernio && <ul><Estado bien={respaldoListo} texto={respaldoListo ? textos.pasos.respaldo.bien : textos.pasos.respaldo.falta} /></ul>}
        </Paso>

        <Paso numero={6} titulo={textos.pasos.prueba.titulo}>
          <p>{textos.pasos.prueba.texto}</p>
        </Paso>
      </ol>
    </Tarjeta>
  )
}

/** Un paso de la guía: número (o visto bueno si ya está listo), título y contenido. */
export function Paso({ numero, titulo, listo, children }: { numero: number; titulo: string; listo?: boolean; children: ReactNode }) {
  return (
    <li className="flex gap-4" data-paso={numero} data-listo={listo ? 'si' : 'no'}>
      <span
        className={`flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${listo ? 'bg-primario text-primario-texto' : 'bg-lavado text-tinta'}`}
        aria-hidden
      >
        {listo ? <IconoCheck className="size-4" /> : numero}
      </span>
      <div className="min-w-0 flex-1 space-y-3 text-[15px] leading-relaxed text-tinta-suave">
        <h3 className="pt-0.5 text-[17px] font-semibold tracking-tight text-tinta">
          {titulo}
          {listo && <span className="sr-only"> ({textos.listo})</span>}
        </h3>
        {children}
      </div>
    </li>
  )
}

/** Texto para copiar (un comando, una dirección o una lista de eventos). */
export function Codigo({ texto }: { texto: string }) {
  const [copiado, setCopiado] = useState(false)
  async function copiar() {
    try {
      await navigator.clipboard.writeText(texto)
      setCopiado(true)
      window.setTimeout(() => setCopiado(false), 2000)
    } catch {
      /* si el navegador no deja copiar, el texto se puede seleccionar a mano */
    }
  }
  return (
    <div className="flex items-start gap-2">
      <pre className="min-w-0 flex-1 overflow-x-auto rounded-control bg-lienzo px-4 py-3 font-mono text-[13px] leading-relaxed whitespace-pre-wrap break-all text-tinta">{texto}</pre>
      <Boton variante="secundario" tamano="chico" onClick={copiar}>
        <IconoCopiar className="size-4" />
        {copiado ? textos.copiado : textos.copiar}
      </Boton>
    </div>
  )
}

export function Enlaces({ enlaces }: { enlaces: { texto: string; url: string }[] }) {
  return (
    <p className="flex flex-wrap gap-x-5 gap-y-1">
      {enlaces.map((e) => (
        <a key={e.url} href={e.url} target="_blank" rel="noreferrer" className="font-medium text-primario hover:underline">
          {e.texto}
        </a>
      ))}
    </p>
  )
}

export function Estado({ bien, texto }: { bien: boolean; texto: string }) {
  return (
    <li className="flex items-start gap-2 text-[13px]">
      <span className={`mt-1.5 size-2 shrink-0 rounded-full ${bien ? 'bg-emerald-500' : 'bg-lavado-fuerte'}`} aria-hidden />
      <span className={bien ? 'text-tinta' : ''}>{texto}</span>
    </li>
  )
}
