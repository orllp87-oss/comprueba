/**
 * Revisa, antes de empezar, que exista el .env y que Supabase local esté encendido
 * con los datos de ejemplo. Si falta algo, explica qué hacer.
 */
export default async function preparar() {
  try {
    process.loadEnvFile('.env')
  } catch {
    throw new Error('Falta el archivo .env. Créalo con los datos de `npx supabase status` (ver README).')
  }
  const url = process.env.VITE_SUPABASE_URL
  const llave = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_ANON_KEY || ''
  if (!url) throw new Error('El archivo .env no tiene VITE_SUPABASE_URL.')
  if (!/127\.0\.0\.1|localhost/.test(url)) {
    throw new Error('Las pruebas solo corren contra Supabase LOCAL (usan los datos de ejemplo). Revisa VITE_SUPABASE_URL en .env')
  }

  const respuesta = await fetch(`${url}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: llave },
    body: JSON.stringify({ email: 'dueno@ejemplo.test', password: 'Demo-1234' }),
  }).catch(() => null)
  if (!respuesta) throw new Error('Supabase local no responde. Ejecuta `npx supabase start` y vuelve a intentar.')
  if (!respuesta.ok) {
    throw new Error('No se pudo entrar con dueno@ejemplo.test. Carga los datos de ejemplo con `npx supabase db reset`.')
  }
}
