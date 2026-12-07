import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { Aviso } from '../components/Aviso'
import { Campo } from '../components/Campo'
import { EncabezadoPagina } from '../components/EncabezadoPagina'
import { EstadoVacio, Esqueleto } from '../components/EstadoVacio'
import { IconoCanal, IconoPersona } from '../components/Iconos'
import { RequierePermiso } from '../components/Rutas'
import { Tabla } from '../components/Tabla'
import { Tarjeta } from '../components/Tarjeta'
import { config } from '../config'
import { listarContactos, type ContactoConCanales } from '../lib/crm'
import { formatearFecha } from '../lib/formato'
import { useNegocio } from '../lib/negocio'

/** Contactos (PRD 3.3): tabla con búsqueda. Cada fila abre la ficha del contacto. */
export function Contactos() {
  return (
    <RequierePermiso permiso="conversaciones.ver">
      <ContenidoContactos />
    </RequierePermiso>
  )
}

function ContenidoContactos() {
  const textos = config.textos.contactos
  const { negocio } = useNegocio()
  const navigate = useNavigate()
  const [contactos, setContactos] = useState<ContactoConCanales[] | null>(null)
  const [busqueda, setBusqueda] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    setContactos(null)
    listarContactos(negocio.id)
      .then(setContactos)
      .catch(() => setError('No se pudieron cargar los contactos. Revisa tu conexión.'))
  }, [negocio.id])

  const visibles = useMemo(() => {
    const texto = busqueda.trim().toLowerCase()
    if (!texto) return contactos ?? []
    return (contactos ?? []).filter((c) =>
      [c.nombre, c.telefono, c.email].some((valor) => (valor ?? '').toLowerCase().includes(texto)),
    )
  }, [contactos, busqueda])

  return (
    <>
      <EncabezadoPagina titulo={textos.titulo} descripcion={textos.descripcion} />
      {error && (
        <div className="mb-6">
          <Aviso tipo="error">{error}</Aviso>
        </div>
      )}
      <Tarjeta>
        <Campo
          etiqueta={textos.buscar}
          type="search"
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
          placeholder="Ej: Camila"
          className="mb-6 max-w-md"
        />
        {contactos === null ? (
          !error && <Esqueleto filas={6} />
        ) : contactos.length === 0 ? (
          <EstadoVacio Icono={IconoPersona} titulo={textos.vacio} texto={textos.vacioTexto} />
        ) : visibles.length === 0 ? (
          <p className="py-8 text-center text-[15px] text-tinta-suave">{textos.sinResultados}</p>
        ) : (
          <Tabla
            filas={visibles}
            clave={(c) => c.id}
            onFila={(c) => navigate(`/contactos/${c.id}`)}
            columnas={[
              { titulo: 'Nombre', celda: (c) => <span className="font-medium">{c.nombre}</span> },
              { titulo: 'Teléfono', celda: (c) => <span className="cifras text-tinta-suave">{c.telefono ?? ''}</span> },
              { titulo: 'Correo', celda: (c) => <span className="text-tinta-suave">{c.email ?? ''}</span>, soloComputador: true },
              {
                titulo: 'Canales',
                celda: (c) => (
                  <span className="flex gap-1">
                    {[...new Set(c.identidades.map((i) => i.plataforma))].map((p) => (
                      <IconoCanal key={p} plataforma={p} className="size-6" />
                    ))}
                  </span>
                ),
              },
              { titulo: 'Desde', celda: (c) => <span className="cifras text-tinta-suave">{formatearFecha(c.creado_en)}</span>, soloComputador: true },
            ]}
          />
        )}
      </Tarjeta>
    </>
  )
}
