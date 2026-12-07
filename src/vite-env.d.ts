/// <reference types="vite/client" />

// Variables de entorno que la app lee desde el archivo .env
// (solo las que empiezan con VITE_ llegan al navegador).
interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string
  /** Nombre antiguo de la llave pública. Se acepta por compatibilidad. */
  readonly VITE_SUPABASE_ANON_KEY?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
