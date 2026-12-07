import { config } from '../config'
import { Logo } from './Logo'

/**
 * Se muestra cuando todavía no existe el archivo .env con los datos de Supabase.
 * Así la app abre con `npm run dev` y te dice qué falta.
 */
export function ConfiguracionPendiente() {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-fondo px-5 py-12">
      <div className="w-full max-w-lg rounded-tarjeta bg-white p-8 sm:p-10">
        <Logo className="text-tinta" />
        <h1 className="mt-8 text-[28px] leading-tight font-bold tracking-tight">Falta conectar Supabase</h1>
        <p className="mt-3 text-[15px] leading-relaxed text-tinta-suave">
          {config.negocio.nombre} ya está funcionando, solo falta conectarla a tu base de datos:
        </p>
        <ol className="mt-6 list-decimal space-y-3 pl-5 text-[15px] leading-relaxed">
          <li>
            Copia el archivo <code className="rounded-md bg-lienzo px-1.5 py-0.5 text-[13px]">.env.example</code> y
            renómbralo a <code className="rounded-md bg-lienzo px-1.5 py-0.5 text-[13px]">.env</code>.
          </li>
          <li>
            En <span className="font-medium">supabase.com</span> abre tu proyecto →{' '}
            <span className="font-medium">Project Settings → API Keys</span>.
          </li>
          <li>
            Pega la URL y la <span className="font-medium">Publishable key</span> en{' '}
            <code className="rounded-md bg-lienzo px-1.5 py-0.5 text-[13px]">VITE_SUPABASE_URL</code> y{' '}
            <code className="rounded-md bg-lienzo px-1.5 py-0.5 text-[13px]">VITE_SUPABASE_PUBLISHABLE_KEY</code>.
          </li>
          <li>
            Detén la app (Ctrl + C) y vuelve a ejecutar{' '}
            <code className="rounded-md bg-lienzo px-1.5 py-0.5 text-[13px]">npm run dev</code>.
          </li>
        </ol>
        <p className="mt-8 text-[13px] text-tinta-suave">Más detalles en el archivo README.md.</p>
      </div>
    </main>
  )
}
