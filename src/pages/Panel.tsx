import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { Aviso } from '../components/Aviso'
import { BotonesExportar } from '../components/BotonesExportar'
import { EncabezadoPagina } from '../components/EncabezadoPagina'
import { IconoChispa } from '../components/Iconos'
import { InvitacionesPendientes } from '../components/InvitacionesPendientes'
import { Tarjeta } from '../components/Tarjeta'
import { config } from '../config'
import { useAuth } from '../lib/auth'
import { formatearMoneda, formatearNumero } from '../lib/formato'
import { useNegocio } from '../lib/negocio'
import { supabase } from '../lib/supabase'
import type { Producto } from '../lib/tipos'

/** Pantalla principal: resumen del negocio activo con datos de la tabla `productos`. */
export function Panel() {
  const textos = config.textos.panel
  const { usuario } = useAuth()
  const { negocio, recargar } = useNegocio()
  const [productos, setProductos] = useState<Producto[]>([])
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    setCargando(true)
    // Productos activos del negocio activo, del más nuevo al más viejo.
    // (Las reglas RLS ya impiden ver los de otros negocios; el filtro elige
    // cuál mostrar cuando la persona pertenece a varios.)
    supabase
      .from('productos')
      .select('*')
      .eq('negocio_id', negocio.id)
      .eq('activo', true)
      .order('creado_en', { ascending: false })
      .then(({ data, error }) => {
        if (error) setError('No se pudieron cargar los productos. ¿Ya ejecutaste las migraciones?')
        else setProductos(data ?? [])
        setCargando(false)
      })
  }, [negocio.id])

  // Cálculos para las tarjetas de resumen
  const unidades = productos.reduce((total, p) => total + p.stock, 0)
  const valorInventario = productos.reduce((total, p) => total + Number(p.precio) * p.stock, 0)
  const nombre = (usuario?.user_metadata?.nombre as string | undefined) || ''

  const resumen = [
    { etiqueta: 'Productos activos', valor: formatearNumero(productos.length) },
    { etiqueta: 'Unidades en stock', valor: formatearNumero(unidades) },
    { etiqueta: 'Valor del inventario', valor: formatearMoneda(valorInventario) },
  ]

  return (
    <>
      <EncabezadoPagina
        titulo={nombre ? `${textos.saludo}, ${nombre.split(' ')[0]}` : textos.titulo}
        descripcion={textos.descripcion}
        acciones={
          <BotonesExportar
            titulo="Productos"
            archivo="productos"
            filas={productos}
            columnas={[
              { titulo: 'Producto', valor: (p) => p.nombre, ancho: 30 },
              { titulo: 'Categoría', valor: (p) => p.categoria ?? 'Sin categoría', ancho: 16 },
              { titulo: 'Precio', valor: (p) => p.precio, tipo: 'moneda', ancho: 12 },
              { titulo: 'Stock', valor: (p) => p.stock, tipo: 'numero', ancho: 10 },
              { titulo: 'Creado', valor: (p) => p.creado_en, tipo: 'fecha', ancho: 14 },
            ]}
          />
        }
      />

      {/* Invitaciones que recibió esta persona de otros negocios */}
      <div className="mb-6 empty:mb-0">
        <InvitacionesPendientes onAceptada={(id) => recargar(id)} />
      </div>

      {error && (
        <div className="mb-6">
          <Aviso tipo="error">{error}</Aviso>
        </div>
      )}

      {/* Resumen: cifras grandes, etiqueta pequeña. El valor en dinero ocupa el doble de ancho. */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {resumen.map((dato, i) => (
          <div
            key={dato.etiqueta}
            className={`rounded-tarjeta bg-white px-6 py-6 sm:px-7 ${i === resumen.length - 1 ? 'col-span-2' : ''}`}
          >
            <p className="text-[15px] text-tinta-suave">{dato.etiqueta}</p>
            <p className="cifras mt-3 text-[32px] leading-none font-bold tracking-[-0.03em] whitespace-nowrap xl:text-[40px]">
              {cargando ? <span className="inline-block h-9 w-28 animate-pulse rounded-xl bg-lienzo" /> : dato.valor}
            </p>
          </div>
        ))}
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* Lista de productos */}
        <Tarjeta titulo={textos.tituloProductos} className="lg:col-span-2">
          {!cargando && productos.length === 0 && !error && (
            <p className="text-[15px] text-tinta-suave">{textos.sinProductos}</p>
          )}
          <ul className="-my-1 divide-y divide-linea">
            {productos.slice(0, 6).map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-4 py-3.5">
                <div className="min-w-0">
                  <p className="truncate text-[15px] font-medium">{p.nombre}</p>
                  <p className="truncate text-[13px] text-tinta-suave">{p.categoria ?? 'Sin categoría'}</p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="cifras text-[15px] font-semibold">{formatearMoneda(Number(p.precio))}</p>
                  <p className="cifras text-[13px] text-tinta-suave">{formatearNumero(p.stock)} en stock</p>
                </div>
              </li>
            ))}
          </ul>
        </Tarjeta>

        {/* Acceso al asistente: la única superficie con el degradado de la marca */}
        <Link
          to="/asistente"
          className="group relative flex min-h-64 flex-col justify-between overflow-hidden rounded-tarjeta bg-linear-to-br from-primario to-secundario p-8 text-primario-texto"
        >
          <IconoChispa className="size-9" />
          <div>
            <h2 className="text-[28px] leading-tight font-bold tracking-tight">{config.textos.asistente.titulo}</h2>
            <p className="mt-2 text-[15px] leading-relaxed opacity-85">{config.textos.asistente.descripcion}</p>
            <span className="mt-6 inline-flex h-10 items-center rounded-full bg-primario-texto/15 px-5 text-[15px] font-medium backdrop-blur transition group-hover:bg-primario-texto/25">
              Abrir asistente
            </span>
          </div>
        </Link>
      </div>
    </>
  )
}
