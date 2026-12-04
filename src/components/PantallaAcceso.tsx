// ⚠️ YA NO SE USA: el login y el registro ahora usan la pantalla deslizante de src/pages/Login.tsx.
//    Se conserva solo como referencia; puedes borrar este archivo.
import type { ReactNode } from 'react'
import { config } from '../config'
import { Logo } from './Logo'

type Props = {
  titulo: string
  subtitulo: string
  children: ReactNode
}

/** Diseño compartido de las pantallas de login y registro. */
export function PantallaAcceso({ titulo, subtitulo, children }: Props) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      {/* Panel de marca (solo en computador) */}
      <aside className="relative hidden overflow-hidden bg-menu p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="absolute -top-24 -right-24 size-96 rounded-full bg-primario/40 blur-3xl" />
        <div className="absolute -bottom-32 -left-16 size-96 rounded-full bg-secundario/30 blur-3xl" />
        <Logo className="relative" />
        <div className="relative max-w-md">
          <p className="text-4xl leading-tight font-bold">{config.negocio.eslogan}</p>
        </div>
        <p className="relative text-sm text-menu-texto">{config.textos.piePagina}</p>
      </aside>

      {/* Formulario */}
      <main className="flex items-center justify-center px-5 py-12 sm:px-8">
        <div className="w-full max-w-sm">
          <Logo className="mb-10 text-slate-900 lg:hidden" />
          <h1 className="text-2xl font-bold text-slate-900">{titulo}</h1>
          <p className="mt-2 text-sm text-slate-500">{subtitulo}</p>
          <div className="mt-8">{children}</div>
        </div>
      </main>
    </div>
  )
}
