import { lazy, Suspense, type ComponentType } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router'
import { ConfiguracionPendiente } from './components/ConfiguracionPendiente'
import { Esqueleto } from './components/EstadoVacio'
import { Layout } from './components/Layout'
import { RutaInvitado, RutaNegocio, RutaProtegida } from './components/Rutas'
import { ProveedorAuth } from './lib/auth'
import { ProveedorBandeja } from './lib/bandeja'
import { supabaseConfigurado } from './lib/supabase'
import { Bandeja } from './pages/Bandeja'
import { Bienvenida } from './pages/Bienvenida'
import { Login } from './pages/Login'
import { Registro } from './pages/Registro'

/**
 * Las pantallas se descargan solo cuando se abren (la app carga más rápido).
 * Mientras llega una pantalla se muestran unas filas grises.
 */
function pantalla<T extends string>(cargar: () => Promise<Record<T, ComponentType>>, nombre: T) {
  const Componente = lazy<ComponentType>(() => cargar().then((modulo) => ({ default: modulo[nombre] })))
  return (
    <Suspense
      fallback={
        <div className="rounded-tarjeta bg-white p-6 sm:p-8">
          <Esqueleto filas={4} />
        </div>
      }
    >
      <Componente />
    </Suspense>
  )
}

const pantallaContactos = pantalla(() => import('./pages/Contactos'), 'Contactos')
const pantallaFichaContacto = pantalla(() => import('./pages/FichaContacto'), 'FichaContacto')
const pantallaOportunidades = pantalla(() => import('./pages/Oportunidades'), 'Oportunidades')
const pantallaRespuestas = pantalla(() => import('./pages/RespuestasRapidas'), 'RespuestasRapidas')
const pantallaCampanas = pantalla(() => import('./pages/Campanas'), 'Campanas')
const pantallaAtencion = pantalla(() => import('./pages/Atencion'), 'Atencion')
const pantallaConexiones = pantalla(() => import('./pages/Conexiones'), 'Conexiones')
const pantallaCanales = pantalla(() => import('./pages/Canales'), 'Canales')
const pantallaReportes = pantalla(() => import('./pages/Reportes'), 'Reportes')
const pantallaPrimerosPasos = pantalla(() => import('./pages/PrimerosPasos'), 'PrimerosPasos')
const pantallaAsistente = pantalla(() => import('./pages/Asistente'), 'Asistente')
const pantallaEquipo = pantalla(() => import('./pages/Equipo'), 'Equipo')
const pantallaConfiguracion = pantalla(() => import('./pages/Configuracion'), 'Configuracion')

/**
 * Mapa de pantallas de la app.
 *
 *   /login, /registro     -> Iniciar sesión / crear cuenta (solo sin sesión)
 *   /bienvenida           -> Crear contraseña (al llegar desde el correo de invitación)
 *   /                     -> Bandeja: lista de conversaciones
 *   /conversaciones/:id   -> Bandeja con el chat de una conversación abierto
 *   /contactos            -> Contactos
 *   /contactos/:id        -> Ficha de un contacto
 *   /oportunidades        -> Embudo de oportunidades
 *   /respuestas-rapidas   -> Respuestas rápidas (solo Dueño)
 *   /campanas             -> Campañas y plantillas de WhatsApp (solo Dueño)
 *   /atencion             -> Horario, reparto, recordatorios y etiquetas (solo Dueño)
 *   /conexiones           -> Llaves de API y avisos a otras apps (solo Dueño)
 *   /canales              -> Canales conectados y Zernio (solo Dueño)
 *   /reportes             -> Reportes
 *   /primeros-pasos       -> Guía de inicio (solo Dueño)
 *   /asistente            -> Asistente IA
 *   /equipo               -> Equipo (solo Dueño)
 *   /configuracion        -> Configuración
 *
 * Las pantallas dentro de <RutaNegocio> pueden usar useNegocio() (negocio activo
 * y permisos) y useBandeja() (conversaciones en vivo y personas del equipo).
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
              <Route element={<ProveedorBandeja />}>
                <Route element={<Layout />}>
                  <Route index element={<Bandeja />} />
                  <Route path="/conversaciones/:id" element={<Bandeja />} />
                  <Route path="/contactos" element={pantallaContactos} />
                  <Route path="/contactos/:id" element={pantallaFichaContacto} />
                  <Route path="/oportunidades" element={pantallaOportunidades} />
                  <Route path="/respuestas-rapidas" element={pantallaRespuestas} />
                  <Route path="/campanas" element={pantallaCampanas} />
                  <Route path="/atencion" element={pantallaAtencion} />
                  <Route path="/conexiones" element={pantallaConexiones} />
                  <Route path="/canales" element={pantallaCanales} />
                  <Route path="/reportes" element={pantallaReportes} />
                  <Route path="/primeros-pasos" element={pantallaPrimerosPasos} />
                  <Route path="/asistente" element={pantallaAsistente} />
                  <Route path="/equipo" element={pantallaEquipo} />
                  <Route path="/configuracion" element={pantallaConfiguracion} />
                </Route>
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
