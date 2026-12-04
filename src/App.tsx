import { BrowserRouter, Navigate, Route, Routes } from 'react-router'
import { ConfiguracionPendiente } from './components/ConfiguracionPendiente'
import { Layout } from './components/Layout'
import { RutaInvitado, RutaNegocio, RutaProtegida } from './components/Rutas'
import { ProveedorAuth } from './lib/auth'
import { supabaseConfigurado } from './lib/supabase'
import { Asistente } from './pages/Asistente'
import { Bienvenida } from './pages/Bienvenida'
import { Configuracion } from './pages/Configuracion'
import { Equipo } from './pages/Equipo'
import { Login } from './pages/Login'
import { Panel } from './pages/Panel'
import { Registro } from './pages/Registro'

/**
 * Mapa de pantallas de la app.
 *
 *   /login           -> Iniciar sesión        (solo sin sesión)
 *   /registro        -> Crear cuenta          (solo sin sesión)
 *   /bienvenida      -> Crear contraseña      (al llegar desde el correo de invitación)
 *   /                -> Panel principal       (requiere sesión y negocio)
 *   /asistente       -> Asistente IA          (requiere sesión y negocio)
 *   /equipo          -> Equipo                (requiere el permiso equipo.ver)
 *   /configuracion   -> Configuración         (requiere sesión y negocio)
 *
 * Las pantallas dentro de <RutaNegocio> pueden usar useNegocio()
 * para saber el negocio activo y los permisos del usuario.
 */
export default function App() {
  // Si falta el archivo .env, mostramos cómo configurarlo.
  if (!supabaseConfigurado) return <ConfiguracionPendiente />

  return (
    <ProveedorAuth>
      <BrowserRouter>
        <Routes>
          <Route element={<RutaInvitado />}>
            <Route path="/login" element={<Login />} />
            <Route path="/registro" element={<Registro />} />
          </Route>

          <Route element={<RutaProtegida />}>
            <Route path="/bienvenida" element={<Bienvenida />} />

            <Route element={<RutaNegocio />}>
              <Route element={<Layout />}>
                <Route index element={<Panel />} />
                <Route path="/asistente" element={<Asistente />} />
                <Route path="/equipo" element={<Equipo />} />
                <Route path="/configuracion" element={<Configuracion />} />
              </Route>
            </Route>
          </Route>

          {/* Cualquier otra dirección vuelve al inicio */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </ProveedorAuth>
  )
}
