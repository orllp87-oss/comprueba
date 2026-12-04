import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Aviso } from '../components/Aviso'
import { Boton } from '../components/Boton'
import { BotonesExportar } from '../components/BotonesExportar'
import { Campo } from '../components/Campo'
import { EncabezadoPagina } from '../components/EncabezadoPagina'
import { RequierePermiso } from '../components/Rutas'
import { Selector } from '../components/Selector'
import { Tarjeta } from '../components/Tarjeta'
import { config } from '../config'
import {
  cambiarEstado,
  cambiarRol,
  cancelarInvitacion,
  invitar,
  listarEquipo,
  listarInvitacionesPendientes,
  listarRoles,
} from '../lib/equipo'
import { formatearFecha } from '../lib/formato'
import { useNegocio } from '../lib/negocio'
import type { Invitacion, MiembroEquipo, Rol } from '../lib/tipos'

/** Mensaje que se muestra después de una acción. */
type Resultado = { tipo: 'exito' | 'error'; texto: string } | null

/**
 * Pantalla Equipo: quién forma parte del negocio y con qué rol.
 *
 * - Todos los que tienen `equipo.ver` ven la lista.
 * - Quien tiene `equipo.gestionar` puede invitar, cambiar roles y desactivar.
 *
 * Las reglas (no cambiar tu propio rol, solo un Dueño toca a otro Dueño,
 * siempre queda un Dueño activo) las valida la base de datos; aquí solo
 * ocultamos los botones que no aplican.
 */
export function Equipo() {
  return (
    <RequierePermiso permiso="equipo.ver">
      <ContenidoEquipo />
    </RequierePermiso>
  )
}

function ContenidoEquipo() {
  const textos = config.textos.equipo
  const { negocio, puede } = useNegocio()
  const gestiona = puede('equipo.gestionar')
  const soyDueno = negocio.rol === 'dueno'

  const [miembros, setMiembros] = useState<MiembroEquipo[]>([])
  const [invitaciones, setInvitaciones] = useState<Invitacion[]>([])
  const [roles, setRoles] = useState<Rol[]>([])
  const [cargando, setCargando] = useState(true)
  const [resultado, setResultado] = useState<Resultado>(null)
  const [ocupado, setOcupado] = useState<string | null>(null)

  const cargar = useCallback(async () => {
    try {
      const [listaMiembros, listaRoles, listaInvitaciones] = await Promise.all([
        listarEquipo(negocio.id),
        listarRoles(),
        gestiona ? listarInvitacionesPendientes(negocio.id) : Promise.resolve([]),
      ])
      setMiembros(listaMiembros)
      setRoles(listaRoles)
      setInvitaciones(listaInvitaciones)
    } catch (err) {
      setResultado({ tipo: 'error', texto: (err as Error).message })
    } finally {
      setCargando(false)
    }
  }, [negocio.id, gestiona])

  useEffect(() => {
    setCargando(true)
    cargar()
  }, [cargar])

  /** Ejecuta una acción, muestra el resultado y recarga la lista. */
  async function hacer(clave: string, accion: () => Promise<unknown>, exito: string): Promise<boolean> {
    setOcupado(clave)
    setResultado(null)
    try {
      await accion()
      setResultado({ tipo: 'exito', texto: exito })
      await cargar()
      return true
    } catch (err) {
      setResultado({ tipo: 'error', texto: (err as Error).message })
      return false
    } finally {
      setOcupado(null)
    }
  }

  // Roles que esta persona puede asignar (solo un Dueño asigna "Dueño")
  const rolesAsignables = roles.filter((r) => r.clave !== 'dueno' || soyDueno)
  const nombreRol = (clave: string) => roles.find((r) => r.clave === clave)?.nombre ?? clave

  /** ¿Puedo cambiar a esta persona? (lo mismo que valida la base de datos) */
  const puedoEditar = (m: MiembroEquipo) => gestiona && !m.es_yo && (m.rol !== 'dueno' || soyDueno)

  return (
    <>
      <EncabezadoPagina
        titulo={textos.titulo}
        descripcion={textos.descripcion}
        acciones={
          <BotonesExportar
            titulo={textos.titulo}
            archivo="equipo"
            filas={miembros}
            columnas={[
              { titulo: 'Nombre', valor: (m) => m.nombre ?? '', ancho: 26 },
              { titulo: 'Correo', valor: (m) => m.email, ancho: 32 },
              { titulo: 'Rol', valor: (m) => m.rol_nombre, ancho: 16 },
              { titulo: 'Estado', valor: (m) => (m.activo ? 'Activo' : 'Desactivado'), ancho: 14 },
              { titulo: 'Desde', valor: (m) => m.creado_en, tipo: 'fecha', ancho: 14 },
            ]}
          />
        }
      />

      {resultado && (
        <div className="mb-6">
          <Aviso tipo={resultado.tipo}>{resultado.texto}</Aviso>
        </div>
      )}

      <div className="space-y-4">
        {gestiona && (
          <FormularioInvitar
            roles={rolesAsignables}
            onInvitar={(email, rol) =>
              hacer(
                'invitar',
                () => invitar(negocio.id, email, rol),
                `Invitación enviada a ${email}. Si ya tenía cuenta, le llegará un aviso en la app.`,
              )
            }
            enviando={ocupado === 'invitar'}
          />
        )}

        {/* Lista de personas */}
        <Tarjeta titulo={textos.tituloPersonas}>
          {cargando ? (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-14 animate-pulse rounded-control bg-lienzo" />
              ))}
            </div>
          ) : (
            <ul className="-my-1 divide-y divide-linea">
              {miembros.map((m) => (
                <li key={m.miembro_id} className="flex flex-wrap items-center gap-x-4 gap-y-3 py-4">
                  <span
                    className={`flex size-10 shrink-0 items-center justify-center rounded-full text-[15px] font-semibold ${
                      m.activo ? 'bg-primario/10 text-primario' : 'bg-lienzo text-tinta-suave/60'
                    }`}
                  >
                    {(m.nombre || m.email).charAt(0).toUpperCase()}
                  </span>
                  {/* min-w-40: en celular el nombre conserva espacio y los botones bajan a otra línea */}
                  <div className="min-w-40 flex-1">
                    <p className={`truncate text-[15px] font-medium ${m.activo ? '' : 'text-tinta-suave/60'}`}>
                      {m.nombre || m.email}
                      {m.es_yo && <span className="ml-1.5 font-normal text-tinta-suave">(tú)</span>}
                    </p>
                    <p className="truncate text-[13px] text-tinta-suave" title={`En el equipo desde el ${formatearFecha(m.creado_en)}`}>
                      {m.nombre ? m.email : `Desde el ${formatearFecha(m.creado_en)}`}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    {puedoEditar(m) && m.activo ? (
                      <Selector
                        tamano="chico"
                        aria-label={`Rol de ${m.nombre || m.email}`}
                        value={m.rol}
                        disabled={ocupado !== null}
                        opciones={(rolesAsignables.some((r) => r.clave === m.rol)
                          ? rolesAsignables
                          : [...rolesAsignables, { clave: m.rol, nombre: m.rol_nombre } as Rol]
                        ).map((r) => ({ valor: r.clave, texto: r.nombre }))}
                        onChange={(e) =>
                          hacer(
                            `rol-${m.miembro_id}`,
                            () => cambiarRol(m.miembro_id, e.target.value),
                            `${m.nombre || m.email} ahora es ${nombreRol(e.target.value)}.`,
                          )
                        }
                      />
                    ) : (
                      <span className="rounded-full bg-lienzo px-3.5 py-2 text-[13px] font-medium text-tinta-suave">
                        {m.rol_nombre}
                      </span>
                    )}

                    {!m.activo && (
                      <span className="rounded-full bg-amber-50 px-3.5 py-2 text-[13px] font-medium text-amber-700">
                        Desactivado
                      </span>
                    )}

                    {puedoEditar(m) && (
                      <Boton
                        variante="secundario"
                        tamano="chico"
                        cargando={ocupado === `estado-${m.miembro_id}`}
                        disabled={ocupado !== null}
                        onClick={() =>
                          hacer(
                            `estado-${m.miembro_id}`,
                            () => cambiarEstado(m.miembro_id, !m.activo),
                            m.activo
                              ? `${m.nombre || m.email} ya no tiene acceso al negocio.`
                              : `${m.nombre || m.email} volvió a tener acceso.`,
                          )
                        }
                      >
                        {m.activo ? 'Desactivar' : 'Reactivar'}
                      </Boton>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Tarjeta>

        {/* Invitaciones pendientes */}
        {gestiona && invitaciones.length > 0 && (
          <Tarjeta titulo={textos.tituloInvitaciones}>
            <ul className="-my-1 divide-y divide-linea">
              {invitaciones.map((inv) => (
                <li key={inv.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
                  <div className="min-w-0">
                    <p className="truncate text-[15px] font-medium">{inv.email}</p>
                    <p className="text-[13px] text-tinta-suave">
                      {nombreRol(inv.rol)}. Vence el {formatearFecha(inv.expira_en)}.
                    </p>
                  </div>
                  <Boton
                    variante="secundario"
                    tamano="chico"
                    cargando={ocupado === `cancelar-${inv.id}`}
                    disabled={ocupado !== null}
                    onClick={() =>
                      hacer(`cancelar-${inv.id}`, () => cancelarInvitacion(inv.id), `Invitación a ${inv.email} cancelada.`)
                    }
                  >
                    Cancelar
                  </Boton>
                </li>
              ))}
            </ul>
          </Tarjeta>
        )}
      </div>
    </>
  )
}

/** Formulario para invitar a alguien por correo. */
function FormularioInvitar({
  roles,
  onInvitar,
  enviando,
}: {
  roles: Rol[]
  onInvitar: (email: string, rol: string) => Promise<boolean>
  enviando: boolean
}) {
  const textos = config.textos.equipo
  const [email, setEmail] = useState('')
  const [rol, setRol] = useState('')

  // Rol por defecto: el de menos poder (el último de la lista)
  const rolElegido = rol || roles[roles.length - 1]?.clave || ''
  const rolDescripcion = roles.find((r) => r.clave === rolElegido)?.descripcion

  async function enviar(e: FormEvent) {
    e.preventDefault()
    // Solo limpiamos el correo si la invitación salió bien
    if (await onInvitar(email.trim(), rolElegido)) setEmail('')
  }

  return (
    <Tarjeta titulo={textos.tituloInvitar} descripcion={textos.descripcionInvitar}>
      {/* En computador: correo, rol y botón en una sola fila */}
      <form onSubmit={enviar}>
        <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_13rem_auto] md:items-end">
          <Campo
            etiqueta="Correo electrónico"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="persona@correo.com"
          />
          <Selector
            etiqueta="Rol"
            value={rolElegido}
            onChange={(e) => setRol(e.target.value)}
            opciones={roles.map((r) => ({ valor: r.clave, texto: r.nombre }))}
          />
          <Boton type="submit" tamano="grande" cargando={enviando} className="w-full md:w-auto" disabled={!rolElegido}>
            {textos.botonInvitar}
          </Boton>
        </div>
        {rolDescripcion && (
          <p className="mt-3 text-[13px] text-tinta-suave">
            {roles.find((r) => r.clave === rolElegido)?.nombre}: {rolDescripcion}
          </p>
        )}
      </form>
    </Tarjeta>
  )
}
