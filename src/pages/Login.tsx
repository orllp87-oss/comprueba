import { useState, type FormEvent, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { Aviso } from '../components/Aviso'
import { config } from '../config'
import { iniciarSesion, registrarse } from '../lib/auth'
import './acceso.css'

/**
 * Pantalla de acceso de Viviendo de IA (login + registro en una sola pantalla).
 *
 * - En /login se ve el formulario para iniciar sesión.
 * - En /registro se ve el formulario para crear cuenta.
 * - Al cambiar de uno a otro, el panel morado se desliza (ver acceso.css).
 *
 * ⚠️ Diseño fijo de la marca: no se rediseña en cada app.
 *    Los textos se cambian en src/config.ts (textos.login y textos.registro)
 *    y los colores en config.colores.
 */
export function Login() {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const enRegistro = pathname.startsWith('/registro')

  const tLogin = config.textos.login
  const tRegistro = config.textos.registro

  // --- Iniciar sesión ---
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [errorLogin, setErrorLogin] = useState('')
  const [entrando, setEntrando] = useState(false)

  async function enviarLogin(e: FormEvent) {
    e.preventDefault()
    setErrorLogin('')
    setEntrando(true)
    try {
      await iniciarSesion(email, password)
      // Al iniciar sesión, la app nos lleva sola al panel (ver RutaInvitado).
    } catch (err) {
      setErrorLogin((err as Error).message)
      setEntrando(false)
    }
  }

  // --- Crear cuenta ---
  const [nombre, setNombre] = useState('')
  const [nombreNegocio, setNombreNegocio] = useState('')
  const [emailNuevo, setEmailNuevo] = useState('')
  const [passwordNuevo, setPasswordNuevo] = useState('')
  const [errorRegistro, setErrorRegistro] = useState('')
  const [creando, setCreando] = useState(false)
  const [revisarCorreo, setRevisarCorreo] = useState(false)

  async function enviarRegistro(e: FormEvent) {
    e.preventDefault()
    setErrorRegistro('')
    setCreando(true)
    try {
      const debeConfirmar = await registrarse(nombre, nombreNegocio, emailNuevo, passwordNuevo)
      // Si no hace falta confirmar el correo, la app entra sola al panel.
      if (debeConfirmar) setRevisarCorreo(true)
    } catch (err) {
      setErrorRegistro((err as Error).message)
    } finally {
      setCreando(false)
    }
  }

  return (
    <div className="acceso">
      <div className={enRegistro ? 'acceso-caja modo-registro' : 'acceso-caja'}>
        <div className="acceso-formularios">
          <div className="acceso-cambio">
            {/* Formulario: iniciar sesión */}
            <form className="acceso-form login" onSubmit={enviarLogin} aria-hidden={enRegistro}>
              <img src={config.negocio.logo} alt={config.negocio.nombre} className="acceso-logo" />
              <h2 className="acceso-titulo">{tLogin.titulo}</h2>
              <p className="acceso-subtitulo">{tLogin.subtitulo}</p>
              {errorLogin && (
                <div className="acceso-aviso">
                  <Aviso tipo="error">{errorLogin}</Aviso>
                </div>
              )}
              <CampoAcceso icono={<IconoCorreo />}>
                <input
                  type="email"
                  placeholder="Correo electrónico"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  tabIndex={enRegistro ? -1 : 0}
                />
              </CampoAcceso>
              <CampoAcceso icono={<IconoCandado />}>
                <input
                  type="password"
                  placeholder="Contraseña"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  tabIndex={enRegistro ? -1 : 0}
                />
              </CampoAcceso>
              <button type="submit" className="acceso-boton" disabled={entrando} tabIndex={enRegistro ? -1 : 0}>
                {entrando ? 'Entrando…' : tLogin.boton}
              </button>
            </form>

            {/* Formulario: crear cuenta */}
            <form className="acceso-form registro" onSubmit={enviarRegistro} aria-hidden={!enRegistro}>
              <img src={config.negocio.logo} alt={config.negocio.nombre} className="acceso-logo" />
              <h2 className="acceso-titulo">{tRegistro.titulo}</h2>
              <p className="acceso-subtitulo">{tRegistro.subtitulo}</p>
              {revisarCorreo ? (
                <div className="acceso-aviso">
                  <Aviso tipo="exito">{tRegistro.revisaCorreo}</Aviso>
                </div>
              ) : (
                <>
                  {errorRegistro && (
                    <div className="acceso-aviso">
                      <Aviso tipo="error">{errorRegistro}</Aviso>
                    </div>
                  )}
                  <CampoAcceso icono={<IconoPersona />}>
                    <input
                      type="text"
                      placeholder="Tu nombre"
                      autoComplete="name"
                      required
                      value={nombre}
                      onChange={(e) => setNombre(e.target.value)}
                      tabIndex={enRegistro ? 0 : -1}
                    />
                  </CampoAcceso>
                  {/* Quien se registra crea su negocio y queda como Dueño */}
                  <CampoAcceso icono={<IconoNegocio />}>
                    <input
                      type="text"
                      placeholder={tRegistro.campoNegocio}
                      autoComplete="organization"
                      required
                      maxLength={120}
                      value={nombreNegocio}
                      onChange={(e) => setNombreNegocio(e.target.value)}
                      tabIndex={enRegistro ? 0 : -1}
                    />
                  </CampoAcceso>
                  <CampoAcceso icono={<IconoCorreo />}>
                    <input
                      type="email"
                      placeholder="Correo electrónico"
                      autoComplete="email"
                      required
                      value={emailNuevo}
                      onChange={(e) => setEmailNuevo(e.target.value)}
                      tabIndex={enRegistro ? 0 : -1}
                    />
                  </CampoAcceso>
                  <CampoAcceso icono={<IconoCandado />}>
                    <input
                      type="password"
                      placeholder="Contraseña (mínimo 8 caracteres)"
                      autoComplete="new-password"
                      required
                      minLength={8}
                      value={passwordNuevo}
                      onChange={(e) => setPasswordNuevo(e.target.value)}
                      tabIndex={enRegistro ? 0 : -1}
                    />
                  </CampoAcceso>
                  <button type="submit" className="acceso-boton" disabled={creando} tabIndex={enRegistro ? 0 : -1}>
                    {creando ? 'Creando…' : tRegistro.boton}
                  </button>
                </>
              )}
            </form>
          </div>
        </div>

        {/* Paneles morados con el botón para cambiar de formulario */}
        <div className="acceso-paneles">
          <div className="acceso-panel izquierdo">
            <div className="contenido">
              <h3>{tLogin.panelTitulo}</h3>
              <p>{tLogin.panelTexto}</p>
              <button
                type="button"
                className="acceso-boton transparente"
                onClick={() => navigate('/registro')}
                tabIndex={enRegistro ? -1 : 0}
              >
                {tLogin.panelBoton}
              </button>
            </div>
          </div>
          <div className="acceso-panel derecho">
            <div className="contenido">
              <h3>{tRegistro.panelTitulo}</h3>
              <p>{tRegistro.panelTexto}</p>
              <button
                type="button"
                className="acceso-boton transparente"
                onClick={() => navigate('/login')}
                tabIndex={enRegistro ? 0 : -1}
              >
                {tRegistro.panelBoton}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

/** Campo redondeado con ícono a la izquierda. */
function CampoAcceso({ icono, children }: { icono: ReactNode; children: ReactNode }) {
  return (
    <label className="acceso-campo">
      {icono}
      {children}
    </label>
  )
}

/* Íconos simples (trazo) para los campos */
function IconoCorreo() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="m3 7 9 6 9-6" />
    </svg>
  )
}

function IconoCandado() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  )
}

function IconoPersona() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21a8 8 0 0 1 16 0" />
    </svg>
  )
}

function IconoNegocio() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 9.5 4.5 4h15L21 9.5" />
      <path d="M3 9.5a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0" />
      <path d="M5 12v8h14v-8" />
      <path d="M10 20v-5h4v5" />
    </svg>
  )
}
