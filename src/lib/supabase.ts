import { createClient } from '@supabase/supabase-js'

/**
 * Conexión con Supabase (base de datos y login).
 *
 * Los datos salen del archivo .env:
 *   VITE_SUPABASE_URL              -> URL de tu proyecto
 *   VITE_SUPABASE_PUBLISHABLE_KEY  -> llave pública ("Publishable key")
 *
 * La llave pública puede estar en el navegador sin problema: lo que protege
 * los datos son las reglas de seguridad (RLS) de supabase/migrations.
 * NUNCA pongas aquí la llave secreta (service_role / sb_secret_...).
 */
const url = import.meta.env.VITE_SUPABASE_URL
const llavePublica =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY

/** `true` cuando el archivo .env ya tiene los datos de Supabase. */
export const supabaseConfigurado = Boolean(url && llavePublica)

// Si aún no hay .env usamos valores de relleno para que la app abra y
// muestre la pantalla "Falta conectar Supabase" en lugar de romperse.
export const supabase = createClient(
  url || 'http://localhost:54321',
  llavePublica || 'falta-configurar',
)
