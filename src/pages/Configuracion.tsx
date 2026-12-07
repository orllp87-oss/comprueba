import { useEffect, useState, type FormEvent } from 'react'
import { Aviso } from '../components/Aviso'
import { Boton } from '../components/Boton'
import { Campo } from '../components/Campo'
import { EncabezadoPagina } from '../components/EncabezadoPagina'
import { GuiaIA } from '../components/GuiaIA'
import { GuiaZernio } from '../components/GuiaZernio'
import { Tarjeta } from '../components/Tarjeta'
import { config } from '../config'
import { cambiarPassword, useAuth } from '../lib/auth'
import { renombrarNegocio } from '../lib/equipo'
import { useNegocio } from '../lib/negocio'
import { supabase } from '../lib/supabase'
import type { Perfil } from '../lib/tipos'

/** Mensaje que se muestra después de guardar. */
type Resultado = { tipo: 'exito' | 'error'; texto: string } | null

/**
 * Pantalla de configuración:
 * 1) Perfil del usuario (tabla `perfiles`)
 * 2) Cambio de contraseña
 * 3) Mi negocio: nombre del negocio activo (tabla `negocios`, permiso negocio.editar)
 * 4) Marca de la app (solo lectura, viene de src/config.ts)
 * 5) Paso a paso para conectar Zernio (solo el Dueño)
 */
export function Configuracion() {
  const textos = config.textos.configuracion
  const { puede } = useNegocio()
  return (
    <>
      <EncabezadoPagina titulo={textos.titulo} descripcion={textos.descripcion} />
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
        <FormularioPerfil />
        <FormularioPassword />
        <MiNegocio />
        <DatosNegocio />
        {/* Paso a paso para conectar Zernio: solo quien administra los canales (el Dueño) */}
        {puede('canales.ver') && <GuiaZernio />}
        {/* Paso a paso para conectar la IA (Anthropic u OpenAI): solo el Dueño */}
        {puede('negocio.editar') && <GuiaIA />}
      </div>
    </>
  )
}

function FormularioPerfil() {
  const { usuario } = useAuth()
  const [nombre, setNombre] = useState('')
  const [telefono, setTelefono] = useState('')
  const [cargando, setCargando] = useState(true)
  const [guardando, setGuardando] = useState(false)
  const [resultado, setResultado] = useState<Resultado>(null)

  // Cargamos el perfil guardado en Supabase
  useEffect(() => {
    if (!usuario) return
    supabase
      .from('perfiles')
      .select('*')
      .eq('id', usuario.id)
      .maybeSingle<Perfil>()
      .then(({ data }) => {
        setNombre(data?.nombre ?? '')
        setTelefono(data?.telefono ?? '')
        setCargando(false)
      })
  }, [usuario])

  async function guardar(e: FormEvent) {
    e.preventDefault()
    if (!usuario) return
    setGuardando(true)
    setResultado(null)

    // upsert = actualiza el perfil, o lo crea si todavía no existe
    const { error } = await supabase
      .from('perfiles')
      .upsert({ id: usuario.id, nombre: nombre.trim(), telefono: telefono.trim() })

    // También guardamos el nombre en la sesión para que el menú lo muestre al instante
    if (!error) await supabase.auth.updateUser({ data: { nombre: nombre.trim() } })

    setResultado(
      error
        ? { tipo: 'error', texto: 'No se pudo guardar. Inténtalo de nuevo.' }
        : { tipo: 'exito', texto: 'Perfil guardado.' },
    )
    setGuardando(false)
  }

  return (
    <Tarjeta titulo="Mi perfil" descripcion="Tus datos personales dentro de la app.">
      <form onSubmit={guardar} className="space-y-4">
        {resultado && <Aviso tipo={resultado.tipo}>{resultado.texto}</Aviso>}
        <Campo etiqueta="Correo electrónico" value={usuario?.email ?? ''} disabled />
        <Campo
          etiqueta="Nombre"
          value={nombre}
          onChange={(e) => setNombre(e.target.value)}
          disabled={cargando}
          maxLength={100}
        />
        <Campo
          etiqueta="Teléfono"
          type="tel"
          value={telefono}
          onChange={(e) => setTelefono(e.target.value)}
          disabled={cargando}
          maxLength={30}
        />
        <Boton type="submit" cargando={guardando} disabled={cargando}>
          Guardar cambios
        </Boton>
      </form>
    </Tarjeta>
  )
}

function FormularioPassword() {
  const [password, setPassword] = useState('')
  const [confirmacion, setConfirmacion] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [resultado, setResultado] = useState<Resultado>(null)

  async function guardar(e: FormEvent) {
    e.preventDefault()
    setResultado(null)
    if (password !== confirmacion) {
      setResultado({ tipo: 'error', texto: 'Las contraseñas no coinciden.' })
      return
    }
    setGuardando(true)
    try {
      await cambiarPassword(password)
      setResultado({ tipo: 'exito', texto: 'Contraseña actualizada.' })
      setPassword('')
      setConfirmacion('')
    } catch (err) {
      setResultado({ tipo: 'error', texto: (err as Error).message })
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Tarjeta titulo="Contraseña" descripcion="Cambia la contraseña con la que entras.">
      <form onSubmit={guardar} className="space-y-4">
        {resultado && <Aviso tipo={resultado.tipo}>{resultado.texto}</Aviso>}
        <Campo
          etiqueta="Nueva contraseña"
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
        <Boton type="submit" cargando={guardando}>
          Cambiar contraseña
        </Boton>
      </form>
    </Tarjeta>
  )
}

/** Nombre del negocio activo. Solo lo puede cambiar quien tiene el permiso negocio.editar. */
function MiNegocio() {
  const { negocio, puede, recargar } = useNegocio()
  const editable = puede('negocio.editar')
  const [nombre, setNombre] = useState(negocio.nombre)
  const [guardando, setGuardando] = useState(false)
  const [resultado, setResultado] = useState<Resultado>(null)

  // Si cambia el negocio activo, mostramos su nombre
  useEffect(() => setNombre(negocio.nombre), [negocio.id, negocio.nombre])

  async function guardar(e: FormEvent) {
    e.preventDefault()
    setGuardando(true)
    setResultado(null)
    try {
      await renombrarNegocio(negocio.id, nombre)
      await recargar()
      setResultado({ tipo: 'exito', texto: 'Nombre del negocio guardado.' })
    } catch (err) {
      setResultado({ tipo: 'error', texto: (err as Error).message })
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Tarjeta
      titulo="Mi negocio"
      descripcion={`Tu rol en este negocio: ${negocio.rol_nombre}.`}
      className="lg:col-span-2"
    >
      <form onSubmit={guardar} className="flex flex-col gap-4 sm:flex-row sm:items-end">
        <Campo
          etiqueta="Nombre del negocio"
          className="flex-1"
          value={nombre}
          onChange={(e) => setNombre(e.target.value)}
          disabled={!editable}
          required
          maxLength={120}
          ayuda={editable ? undefined : 'Solo quien tiene permiso puede cambiarlo.'}
        />
        {editable && (
          <Boton type="submit" tamano="grande" cargando={guardando} disabled={nombre.trim() === negocio.nombre}>
            Guardar
          </Boton>
        )}
      </form>
      {resultado && (
        <div className="mt-4">
          <Aviso tipo={resultado.tipo}>{resultado.texto}</Aviso>
        </div>
      )}
    </Tarjeta>
  )
}

/** Marca de la app tomada de src/config.ts (solo lectura). */
function DatosNegocio() {
  const { negocio, region, contacto, colores } = config
  const datos = [
    { etiqueta: 'Nombre', valor: negocio.nombre },
    { etiqueta: 'Moneda', valor: region.moneda },
    { etiqueta: 'Idioma', valor: region.idioma },
    { etiqueta: 'Correo', valor: contacto.email },
    { etiqueta: 'Teléfono', valor: contacto.telefono },
    { etiqueta: 'Sitio web', valor: contacto.sitioWeb },
  ]

  return (
    <Tarjeta
      titulo="Marca de la app"
      descripcion="Logo, colores y contacto de la app. Para cambiarlos, edita el archivo src/config.ts."
      className="lg:col-span-2"
    >
      <div className="flex flex-wrap items-center gap-4">
        <img src={negocio.logo} alt="Logo" className="h-12 w-auto max-w-32 object-contain" />
        <div className="flex flex-wrap gap-2">
          {Object.entries(colores).map(([nombre, color]) => (
            <span
              key={nombre}
              title={`${nombre}: ${color}`}
              className="size-7 rounded-full ring-1 ring-black/10 ring-inset"
              style={{ backgroundColor: color }}
            />
          ))}
        </div>
      </div>
      <dl className="mt-6 grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
        {datos.map((d) => (
          <div key={d.etiqueta}>
            <dt className="text-[13px] text-tinta-suave">{d.etiqueta}</dt>
            <dd className="mt-1 truncate text-[15px] font-medium">{d.valor}</dd>
          </div>
        ))}
      </dl>
      <a
        href={`https://wa.me/${contacto.whatsapp}`}
        target="_blank"
        rel="noreferrer"
        className="mt-6 inline-flex text-[15px] font-medium text-primario hover:underline"
      >
        Escribir por WhatsApp
      </a>
    </Tarjeta>
  )
}
