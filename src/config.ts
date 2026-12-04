/**
 * ============================================================
 *  ⚙️  CONFIGURACIÓN DEL NEGOCIO (white-label)
 * ============================================================
 *  Este es el ÚNICO archivo que necesitas editar para cambiar
 *  la marca de la app: nombre, logo, colores, textos, moneda,
 *  idioma, datos de contacto y nombres de los roles del equipo.
 *
 *  Toda la app lee estos valores. No hace falta tocar nada más.
 *  Guarda el archivo y la app se actualiza sola en el navegador.
 * ============================================================
 */

// 1) Nombre del negocio. Se usa en el menú, en los textos y en la pestaña del navegador.
const NOMBRE_NEGOCIO = 'Viviendo de IA'

export const config = {
  // ---------------------------------------------------------
  // Marca
  // ---------------------------------------------------------
  negocio: {
    nombre: NOMBRE_NEGOCIO,
    eslogan: 'Sistemas con IA para tu negocio',
    // Pon tu logo en la carpeta `public/` y escribe aquí su nombre.
    // Puede ser cuadrado u horizontal (SVG o PNG). Se muestra a unos 36-44 px de alto.
    logo: '/logo.svg',
  },

  // ---------------------------------------------------------
  // Colores (formato hexadecimal: #RRGGBB)
  // Tip: busca "color picker" en Google para elegir tus colores.
  // ---------------------------------------------------------
  colores: {
    // Marca VIA (Viviendo de IA): morados del logo
    primario: '#7A0BC0', // botones, enlaces y opción activa del menú
    primarioTexto: '#FFFFFF', // texto que va encima del color primario
    secundario: '#A100F2', // detalles, acentos y degradados
    fondo: '#F5F5F7', // fondo general de la app (gris muy claro)
    menu: '#FFFFFF', // fondo del menú lateral
    menuTexto: '#1D1D1F', // texto del menú lateral
  },

  // ---------------------------------------------------------
  // Idioma y moneda
  // ---------------------------------------------------------
  region: {
    // Formato de números y fechas. Ejemplos: 'es-419' (Latinoamérica),
    // 'es-MX', 'es-CO', 'es-EC', 'es-PE', 'es-ES', 'en-US'.
    idioma: 'es-419',
    // Código de moneda de 3 letras. Ejemplos: 'USD', 'MXN', 'COP', 'PEN', 'EUR'.
    moneda: 'USD',
  },

  // ---------------------------------------------------------
  // Datos de contacto (se muestran en la página de Configuración)
  // ---------------------------------------------------------
  contacto: {
    email: 'hola@minegocio.com',
    telefono: '+1 555 000 0000',
    whatsapp: '15550000000', // solo números, con código de país
    sitioWeb: 'https://minegocio.com',
  },

  // ---------------------------------------------------------
  // Roles del equipo: nombre y descripción que se ven en Equipo,
  // en el menú lateral, en las invitaciones y en los avisos.
  // La clave (dueno, admin, miembro) es la de la base de datos: no la cambies.
  // Los roles propios de cada app se agregan aquí con su clave (ej. profesional).
  // ---------------------------------------------------------
  roles: {
    dueno: { nombre: 'Dueño', descripcion: 'Control total del negocio, incluido su equipo y otros dueños.' },
    admin: { nombre: 'Administrador', descripcion: 'Gestiona el equipo y los datos del negocio.' },
    miembro: { nombre: 'Miembro', descripcion: 'Consulta la información del negocio.' },
  } as Record<string, { nombre: string; descripcion?: string }>,

  // ---------------------------------------------------------
  // Asistente de IA
  // ---------------------------------------------------------
  ia: {
    nombreAsistente: 'Asistente',
    // Instrucciones que sigue la IA en cada respuesta (su "personalidad").
    instrucciones: `Eres el asistente virtual de ${NOMBRE_NEGOCIO}. Responde siempre en español, con amabilidad, de forma clara y breve. Si no sabes algo, dilo con honestidad.`,
  },

  // ---------------------------------------------------------
  // Textos de la app
  // ---------------------------------------------------------
  textos: {
    menu: {
      panel: 'Panel principal',
      asistente: 'Asistente IA',
      equipo: 'Equipo',
      configuracion: 'Configuración',
      cerrarSesion: 'Cerrar sesión',
    },
    login: {
      titulo: 'Inicia sesión',
      subtitulo: `Entra para administrar ${NOMBRE_NEGOCIO}.`,
      boton: 'Entrar',
      sinCuenta: '¿No tienes cuenta?',
      enlaceRegistro: 'Regístrate gratis',
      // Panel morado que aparece al lado del formulario
      panelTitulo: '¿Eres nuevo?',
      panelTexto: 'Crea tu cuenta en segundos y empieza a trabajar con inteligencia artificial.',
      panelBoton: 'Crear cuenta',
    },
    registro: {
      titulo: 'Crea tu cuenta',
      subtitulo: `Empieza a usar ${NOMBRE_NEGOCIO} en menos de un minuto.`,
      boton: 'Crear cuenta',
      // Quien se registra crea su negocio y queda como Dueño
      campoNegocio: 'Nombre de tu negocio',
      conCuenta: '¿Ya tienes cuenta?',
      enlaceLogin: 'Inicia sesión',
      // Panel morado que aparece al lado del formulario
      panelTitulo: '¿Ya tienes cuenta?',
      panelTexto: '¡Qué bueno verte de nuevo! Inicia sesión para continuar.',
      panelBoton: 'Iniciar sesión',
      revisaCorreo:
        'Te enviamos un correo para confirmar tu cuenta. Ábrelo y luego inicia sesión.',
    },
    panel: {
      titulo: 'Panel principal',
      saludo: 'Hola',
      descripcion: 'Este es el resumen de tu negocio hoy.',
      tituloProductos: 'Productos recientes',
      sinProductos: 'Todavía no hay productos en este negocio.',
    },
    asistente: {
      titulo: 'Asistente IA',
      descripcion: 'Pregúntale lo que necesites sobre tu negocio.',
      placeholder: 'Escribe tu pregunta…',
      boton: 'Enviar',
      bienvenida: `¡Hola! Soy el asistente de ${NOMBRE_NEGOCIO}. ¿En qué te ayudo hoy?`,
    },
    configuracion: {
      titulo: 'Configuración',
      descripcion: 'Administra tu perfil y los datos de tu negocio.',
    },
    equipo: {
      titulo: 'Equipo',
      descripcion: 'Invita personas a tu negocio y define qué puede hacer cada una.',
      tituloInvitar: 'Invitar a alguien',
      descripcionInvitar: 'Le llegará un correo para crear su contraseña y entrar.',
      botonInvitar: 'Enviar invitación',
      tituloPersonas: 'Personas',
      tituloInvitaciones: 'Invitaciones pendientes',
    },
    bienvenida: {
      titulo: '¡Te damos la bienvenida!',
      descripcion: 'Crea tu contraseña para entrar al equipo.',
      boton: 'Entrar al equipo',
    },
    sinNegocio: {
      titulo: 'Todavía no perteneces a ningún negocio',
      descripcion: 'Acepta una invitación o crea tu propio negocio para empezar.',
      campoNegocio: 'Nombre de tu negocio',
      botonCrear: 'Crear mi negocio',
    },
    notificaciones: {
      titulo: 'Notificaciones',
      vacio: 'No tienes notificaciones.',
      marcarTodas: 'Marcar todas como leídas',
    },
    piePagina: `© ${new Date().getFullYear()} ${NOMBRE_NEGOCIO}`,
  },
}

export type Config = typeof config
