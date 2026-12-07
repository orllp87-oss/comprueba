import { useCallback, useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { Aviso } from '../components/Aviso'
import { Boton } from '../components/Boton'
import { EncabezadoPagina } from '../components/EncabezadoPagina'
import { Esqueleto } from '../components/EstadoVacio'
import { IconoCanal, IconoCopiar } from '../components/Iconos'
import { Modal } from '../components/Modal'
import { RequierePermiso } from '../components/Rutas'
import { Tarjeta } from '../components/Tarjeta'
import { config } from '../config'
import {
  activarDemo, borrarDemo, estadoZernio, iniciarConexion, listarCanales, revisarTelegram, simularMensajeDemo, sincronizarCanales,
  type CodigoTelegram,
} from '../lib/crm'
import { formatearFecha, formatearHora } from '../lib/formato'
import { useNegocio } from '../lib/negocio'
import type { Canal, EstadoZernio } from '../lib/tipos'

/** Fecha y hora cortas. */
const momento = (fecha: string | null) => (fecha ? `${formatearFecha(fecha)}, ${formatearHora(fecha)}` : 'Todavía no')

/**
 * Canales (PRD 3.6): cuentas conectadas en Zernio, botón para conectar una
 * cuenta nueva con el flujo oficial de Zernio y estado del webhook.
 * También el modo demo, para probar sin cuenta de Zernio.
 */
export function Canales() {
  return (
    <RequierePermiso permiso="canales.ver">
      <ContenidoCanales />
    </RequierePermiso>
  )
}

function ContenidoCanales() {
  const textos = config.textos.canales
  const { negocio } = useNegocio()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const [canales, setCanales] = useState<Canal[] | null>(null)
  const [zernio, setZernio] = useState<EstadoZernio | null>(null)
  const [ocupado, setOcupado] = useState('')
  const [aviso, setAviso] = useState<{ tipo: 'exito' | 'error'; texto: string } | null>(null)
  const [copiado, setCopiado] = useState(false)
  const [conversacionDemo, setConversacionDemo] = useState<number | null>(null)
  /** Código para conectar Telegram (mientras la ventana está abierta). */
  const [telegram, setTelegram] = useState<CodigoTelegram | null>(null)
  const [avisoTelegram, setAvisoTelegram] = useState('')

  const cargarCanales = useCallback(() => listarCanales(negocio.id).then(setCanales).catch(() => setCanales([])), [negocio.id])
  const cargarEstado = useCallback(
    () => estadoZernio(negocio.id).then(setZernio).catch((err) => setAviso({ tipo: 'error', texto: (err as Error).message })),
    [negocio.id],
  )

  /** Ejecuta una acción mostrando el resultado. */
  async function hacer(nombre: string, accion: () => Promise<string | void>) {
    setOcupado(nombre)
    setAviso(null)
    try {
      const texto = await accion()
      if (texto) setAviso({ tipo: 'exito', texto })
    } catch (err) {
      setAviso({ tipo: 'error', texto: (err as Error).message })
    } finally {
      setOcupado('')
    }
  }

  const actualizar = useCallback(async () => {
    await sincronizarCanales(negocio.id)
    await Promise.all([cargarCanales(), cargarEstado()])
  }, [negocio.id, cargarCanales, cargarEstado])

  useEffect(() => {
    setCanales(null)
    setZernio(null)
    cargarCanales()
    cargarEstado()
  }, [cargarCanales, cargarEstado])

  // Al volver de conectar una cuenta en Zernio (?conectado=whatsapp) se actualiza la lista sola
  useEffect(() => {
    const conectado = params.get('conectado')
    const errorZernio = params.get('error')
    if (!conectado && !errorZernio) return
    setParams({}, { replace: true })
    if (errorZernio) {
      setAviso({ tipo: 'error', texto: 'Zernio no pudo conectar la cuenta. Inténtalo de nuevo.' })
      return
    }
    hacer('actualizar', async () => {
      await actualizar()
      return 'Cuenta conectada. Ya puedes recibir mensajes de ese canal.'
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function conectar(plataforma: string) {
    await hacer(`conectar-${plataforma}`, async () => {
      const inicio = await iniciarConexion(negocio.id, plataforma)
      // Telegram: se muestra el código que hay que enviarle al bot
      if (inicio.telegram) {
        setAvisoTelegram('')
        return setTelegram(inicio.telegram)
      }
      // Los demás: flujo oficial de Zernio. Se abre su página y al terminar vuelve a esta pantalla
      if (inicio.url) window.location.assign(inicio.url)
    })
  }

  /** Telegram: pregunta a Zernio si el bot ya recibió el código. */
  async function comprobarTelegram() {
    if (!telegram) return
    setOcupado('telegram')
    setAvisoTelegram('')
    try {
      const estado = await revisarTelegram(negocio.id, telegram.codigo)
      if (estado === 'connected') {
        setTelegram(null)
        await Promise.all([cargarCanales(), cargarEstado()])
        setAviso({ tipo: 'exito', texto: textos.telegramListo })
      } else {
        setAvisoTelegram(estado === 'expired' ? textos.telegramVencido : textos.telegramPendiente)
      }
    } catch (err) {
      setAvisoTelegram((err as Error).message)
    } finally {
      setOcupado('')
    }
  }

  async function copiar(texto: string) {
    try {
      await navigator.clipboard.writeText(texto)
      setCopiado(true)
      window.setTimeout(() => setCopiado(false), 2000)
    } catch {
      setAviso({ tipo: 'error', texto: 'No se pudo copiar. Selecciona el texto y cópialo a mano.' })
    }
  }

  // Dirección del webhook: la de tu proyecto de Supabase (la misma del archivo .env)
  const urlWebhook = `${(import.meta.env.VITE_SUPABASE_URL ?? '').replace(/\/+$/, '')}/functions/v1/zernio-webhook`
  const reales = (canales ?? []).filter((c) => !c.es_demo)
  const demo = (canales ?? []).filter((c) => c.es_demo)
  const sinLlave = zernio !== null && !zernio.llave_configurada

  const fila = (c: Canal) => (
    <li key={c.id} className="flex items-center gap-3 py-3.5">
      <IconoCanal plataforma={c.plataforma} className="size-10" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px] font-medium">{c.nombre}</p>
        <p className="text-[13px] text-tinta-suave">{config.textos.canalesNombres[c.plataforma]}</p>
      </div>
      <span
        className={`shrink-0 rounded-full px-3 py-1 text-[13px] font-medium ${
          c.es_demo ? 'bg-lienzo text-tinta-suave' : c.estado === 'conectado' ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700'
        }`}
      >
        {c.es_demo ? textos.demo : c.estado === 'conectado' ? textos.conectado : textos.desconectado}
      </span>
    </li>
  )

  return (
    <>
      <EncabezadoPagina titulo={textos.titulo} descripcion={textos.descripcion} />

      {aviso && (
        <div className="mb-4">
          <Aviso tipo={aviso.tipo}>{aviso.texto}</Aviso>
        </div>
      )}

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
        {/* Cuentas conectadas */}
        <Tarjeta
          titulo={textos.tituloCuentas}
          descripcion={textos.descripcionCuentas}
          className="lg:col-span-2"
          acciones={
            <Boton variante="secundario" onClick={() => hacer('actualizar', actualizar)} cargando={ocupado === 'actualizar'} disabled={sinLlave || zernio === null}>
              {textos.actualizar}
            </Boton>
          }
        >
          {sinLlave && (
            <div className="mb-6 space-y-3 rounded-2xl bg-primario/5 px-5 py-4" role="status">
              <p className="text-[15px] font-semibold">{textos.sinLlaveTitulo}</p>
              <p className="text-[15px] leading-relaxed">{textos.sinLlave}</p>
              <code className="block overflow-x-auto rounded-control bg-white px-4 py-3 text-[13px] whitespace-nowrap">
                npx supabase secrets set ZERNIO_API_KEY=sk_tu_llave ZERNIO_WEBHOOK_SECRET=tu_secreto
              </code>
            </div>
          )}

          {canales === null ? (
            <Esqueleto filas={3} />
          ) : reales.length === 0 ? (
            <p className="text-[15px] text-tinta-suave">{textos.sinCuentas}</p>
          ) : (
            <ul className="-my-1 divide-y divide-linea">{reales.map(fila)}</ul>
          )}

          <div className="mt-6 flex flex-wrap gap-2">
            {Object.entries(config.textos.canalesNombres).map(([plataforma, nombre]) => (
              <Boton
                key={plataforma}
                variante="secundario"
                onClick={() => conectar(plataforma)}
                cargando={ocupado === `conectar-${plataforma}`}
                disabled={sinLlave || zernio === null || ocupado !== ''}
              >
                {textos.conectar} {nombre}
              </Boton>
            ))}
          </div>
        </Tarjeta>

        {/* Estado de Zernio y del webhook */}
        <Tarjeta titulo={textos.tituloZernio}>
          {zernio === null ? (
            <Esqueleto filas={3} alto="h-10" />
          ) : (
            <dl className="space-y-4">
              <Dato
                etiqueta="Llave de la API"
                valor={!zernio.llave_configurada ? 'Sin configurar' : zernio.api.ok ? 'Funciona' : 'No responde'}
                bien={zernio.llave_configurada && zernio.api.ok}
                detalle={zernio.api.error}
              />
              <Dato
                etiqueta="Respaldo cada 15 minutos"
                valor={zernio.respaldo_configurado ? `Última vez: ${momento(zernio.integracion.ultima_sincronizacion_en)}` : 'Sin configurar (falta CRON_SECRET)'}
                bien={zernio.respaldo_configurado && Boolean(zernio.integracion.ultima_sincronizacion_en)}
                detalle={zernio.integracion.ultimo_error}
              />
            </dl>
          )}
        </Tarjeta>

        <Tarjeta titulo={textos.tituloWebhook} descripcion={textos.descripcionWebhook}>
          {zernio === null ? (
            <Esqueleto filas={3} alto="h-10" />
          ) : (
            <div className="space-y-4">
              <div className="flex items-center gap-2">
                <code className="block min-w-0 flex-1 overflow-x-auto rounded-control bg-lienzo px-4 py-3 text-[13px] whitespace-nowrap">{urlWebhook}</code>
                <Boton variante="secundario" tamano="chico" onClick={() => copiar(urlWebhook)}>
                  <IconoCopiar className="size-4" />
                  {copiado ? textos.copiado : textos.copiar}
                </Boton>
              </div>
              <dl className="space-y-4">
                <Dato
                  etiqueta="Secreto del webhook"
                  valor={zernio.secreto_webhook_configurado ? 'Configurado' : 'Sin configurar (falta ZERNIO_WEBHOOK_SECRET)'}
                  bien={zernio.secreto_webhook_configurado}
                />
                <Dato
                  etiqueta="Último evento recibido"
                  valor={momento(zernio.integracion.ultimo_evento_en)}
                  bien={Boolean(zernio.integracion.ultimo_evento_en)}
                  detalle={
                    zernio.integracion.eventos_con_error > 0
                      ? `${zernio.integracion.eventos_con_error} evento(s) con error en las últimas 24 horas. El respaldo los vuelve a intentar.`
                      : null
                  }
                />
              </dl>
            </div>
          )}
        </Tarjeta>

        {/* Modo demo */}
        <Tarjeta titulo={textos.tituloDemo} descripcion={textos.descripcionDemo} className="lg:col-span-2">
          {demo.length > 0 && <ul className="-mt-1 mb-6 divide-y divide-linea">{demo.map(fila)}</ul>}
          <div className="flex flex-wrap gap-2">
            {demo.length === 0 ? (
              <Boton
                onClick={() => hacer('demo', async () => { await activarDemo(negocio.id); await cargarCanales() })}
                cargando={ocupado === 'demo'}
                disabled={canales === null}
              >
                {textos.activarDemo}
              </Boton>
            ) : (
              <>
                <Boton
                  onClick={() =>
                    hacer('simular', async () => {
                      setConversacionDemo(await simularMensajeDemo(negocio.id))
                      return textos.simulado
                    })
                  }
                  cargando={ocupado === 'simular'}
                >
                  {textos.simular}
                </Boton>
                {conversacionDemo && (
                  <Boton variante="secundario" onClick={() => navigate(`/conversaciones/${conversacionDemo}`)}>
                    Abrir la conversación
                  </Boton>
                )}
                <Boton
                  variante="secundario"
                  onClick={() => {
                    if (!window.confirm(textos.confirmarBorrarDemo)) return
                    hacer('borrar-demo', async () => {
                      await borrarDemo(negocio.id)
                      setConversacionDemo(null)
                      await cargarCanales()
                    })
                  }}
                  cargando={ocupado === 'borrar-demo'}
                >
                  {textos.borrarDemo}
                </Boton>
              </>
            )}
          </div>
        </Tarjeta>
      </div>

      {/* Telegram: código que se envía al bot de Zernio */}
      {telegram && (
        <Modal titulo={textos.telegramTitulo} descripcion={textos.telegramTexto} onCerrar={() => setTelegram(null)}>
          <div className="space-y-5">
            <p className="cifras rounded-control bg-lienzo px-5 py-4 text-center text-[28px] font-semibold tracking-wide select-all" data-codigo-telegram>
              {telegram.codigo}
            </p>
            {telegram.bot && (
              <p className="text-[15px] text-tinta-suave">
                {textos.telegramBot} <span className="font-medium text-tinta">@{telegram.bot.replace(/^@/, '')}</span>
              </p>
            )}
            {telegram.instrucciones.length > 0 && (
              <ol className="list-decimal space-y-1.5 pl-5 text-[15px] leading-relaxed text-tinta-suave">
                {telegram.instrucciones.map((paso) => (
                  <li key={paso}>{paso}</li>
                ))}
              </ol>
            )}
            <p className="text-xs text-tinta-suave">{textos.telegramVence} {telegram.minutos} minutos.</p>
            {avisoTelegram && <Aviso tipo="info">{avisoTelegram}</Aviso>}
            <Boton onClick={comprobarTelegram} cargando={ocupado === 'telegram'}>{textos.telegramRevisar}</Boton>
          </div>
        </Modal>
      )}
    </>
  )
}

/** Un dato con su estado (punto verde si está bien). */
function Dato({ etiqueta, valor, bien, detalle }: { etiqueta: string; valor: string; bien: boolean; detalle?: string | null }) {
  return (
    <div>
      <dt className="text-[13px] text-tinta-suave">{etiqueta}</dt>
      <dd className="mt-1 flex items-start gap-2 text-[15px] font-medium">
        <span className={`mt-[7px] size-2 shrink-0 rounded-full ${bien ? 'bg-emerald-500' : 'bg-lavado-fuerte'}`} aria-hidden />
        <span className="min-w-0 break-words">{valor}</span>
      </dd>
      {detalle && <p className="mt-1 pl-4 text-[13px] leading-relaxed text-tinta-suave">{detalle}</p>}
    </div>
  )
}
