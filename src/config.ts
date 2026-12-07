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
    eslogan: 'Todas tus conversaciones en un solo lugar',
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
  // La clave (dueno, agente) es la de la base de datos: no la cambies.
  // ---------------------------------------------------------
  roles: {
    dueno: { nombre: 'Dueño', descripcion: 'Ve y gestiona todo: conversaciones, contactos, oportunidades, canales, reportes y el equipo.' },
    agente: { nombre: 'Agente', descripcion: 'Atiende sus conversaciones y las que están sin asignar.' },
  } as Record<string, { nombre: string; descripcion?: string }>,

  // ---------------------------------------------------------
  // Textos de la app
  // ---------------------------------------------------------
  textos: {
    menu: {
      bandeja: 'Bandeja',
      contactos: 'Contactos',
      oportunidades: 'Oportunidades',
      respuestas: 'Respuestas rápidas',
      campanas: 'Campañas',
      canales: 'Canales',
      reportes: 'Reportes',
      primerosPasos: 'Primeros pasos',
      asistente: 'Asistente IA',
      atencion: 'Atención',
      equipo: 'Equipo',
      configuracion: 'Configuración',
      cerrarSesion: 'Cerrar sesión',
      plegar: 'Plegar menú',
      desplegar: 'Desplegar menú',
    },
    login: {
      titulo: 'Inicia sesión',
      subtitulo: `Entra para administrar ${NOMBRE_NEGOCIO}.`,
      boton: 'Entrar',
      sinCuenta: '¿No tienes cuenta?',
      enlaceRegistro: 'Regístrate gratis',
      // Panel morado que aparece al lado del formulario
      panelTitulo: '¿Eres nuevo?',
      panelTexto: 'Crea tu cuenta en segundos y atiende WhatsApp, Instagram, Facebook y más canales desde un solo lugar.',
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
    // -------------------------------------------------------
    // Nombres de los canales y de las etapas del embudo
    // -------------------------------------------------------
    canalesNombres: {
      whatsapp: 'WhatsApp', instagram: 'Instagram', facebook: 'Facebook',
      telegram: 'Telegram', twitter: 'X', tiktok: 'TikTok', bluesky: 'Bluesky',
    } as Record<string, string>,
    etapas: {
      nueva: 'Nueva',
      contactado: 'Contactado',
      propuesta: 'Propuesta',
      ganada: 'Ganada',
      perdida: 'Perdida',
    } as Record<string, string>,
    estadosMensaje: {
      enviando: 'Enviando…',
      enviado: 'Enviado',
      entregado: 'Entregado',
      leido: 'Leído',
      fallo: 'Falló',
    } as Record<string, string>,
    bandeja: {
      titulo: 'Bandeja',
      descripcion: 'WhatsApp, Instagram, Facebook, Telegram, X, TikTok y Bluesky en un solo lugar.',
      filtros: { mias: 'Mías', sinAsignar: 'Sin asignar', todas: 'Todas', cerradas: 'Cerradas' },
      todosLosCanales: 'Todos los canales',
      todasLasEtiquetas: 'Todas las etiquetas',
      pidePersona: 'Pide una persona',
      buscar: 'Buscar por nombre o texto',
      vacio: 'No hay conversaciones aquí',
      vacioTexto: 'Cuando un cliente te escriba, su conversación aparecerá en esta lista.',
      sinResultados: 'Ninguna conversación coincide con tu búsqueda.',
      sinAsignar: 'Sin asignar',
      elegir: 'Elige una conversación',
      elegirTexto: 'Selecciona una conversación de la lista para ver sus mensajes y responder.',
      sinAcceso: 'No tienes acceso a esta conversación.',
      sinAccesoTexto: 'Está asignada a otra persona o ya no existe.',
      volver: 'Volver a la bandeja',
      sonidoActivo: 'Sonido activado',
      sonidoApagado: 'Sonido desactivado',
    },
    chat: {
      escribir: 'Escribe un mensaje',
      enviar: 'Enviar',
      respuestaRapida: 'Respuesta rápida',
      sugerir: 'Sugerir con IA',
      resumir: 'Resumir',
      detalles: 'Detalles',
      // La IA que responde sola (se enciende en la pantalla Asistente IA)
      detenerIA: 'Detener IA',
      reactivarIA: 'Reactivar IA',
      iaRespondiendo: 'la IA responde',
      iaDetenida: 'IA detenida',
      autorIA: 'IA',
      reintentar: 'Reintentar',
      sugerenciaLista: 'Sugerencia de la IA lista. Revísala y edítala antes de enviar: no se envía sola.',
      tituloResumen: 'Resumen de la conversación',
      sinRespuestas: 'Todavía no hay respuestas rápidas guardadas.',
      // Texto exacto del PRD para la ventana de 24 horas de WhatsApp
      ventanaWhatsapp: 'Pasaron más de 24 horas. WhatsApp solo permite enviar una plantilla aprobada.',
      // Plantillas de WhatsApp (para escribir pasadas las 24 horas)
      enviarPlantilla: 'Enviar plantilla',
      tituloPlantilla: 'Enviar una plantilla de WhatsApp',
      elegirPlantilla: 'Plantilla',
      sinPlantillas: 'Todavía no hay plantillas aprobadas para este número. El Dueño las trae desde la pantalla Campañas.',
      datoPlantilla: 'Dato',
      vistaPrevia: 'Así lo verá el cliente',
      autorPlantilla: 'Plantilla',
      // Archivos
      adjuntar: 'Adjuntar archivo',
      quitarAdjunto: 'Quitar el archivo',
      subiendo: 'Subiendo archivo…',
      sinAdjuntosBluesky: 'Bluesky no permite enviar archivos por mensaje.',
      adjuntoTiktok: 'TikTok solo permite enviar una imagen sin texto, o solo texto.',
      ventanaMeta: 'Pasaron más de 7 días desde el último mensaje del cliente. La plataforma ya no permite responderle hasta que vuelva a escribir.',
      ventanaTiktok: 'Pasaron más de 48 horas. TikTok solo permite responder dentro de las 48 horas siguientes al último mensaje del cliente.',
      etiquetaHumana: 'Pasaron más de 24 horas: la respuesta se enviará como mensaje de un agente humano, que la plataforma permite hasta 7 días después del último mensaje del cliente.',
      cerrada: 'Esta conversación está cerrada. Si el cliente vuelve a escribir, se reabre sola.',
      sinConexion: 'Sin conexión a internet. Lo que escribiste no se pierde: podrás enviarlo cuando vuelva la conexión.',
      marcadores: {
        sinTexto: 'Mensaje sin texto',
        sticker: 'Sticker',
        reaccion: 'Reaccionó con',
        foto: 'Foto',
        video: 'Video',
        audio: 'Audio',
        documento: 'Documento',
        adjunto: 'Adjunto',
      },
      verAdjunto: 'Abrir',
      transcripcion: 'Transcripción:',
      adjuntoNoDisponible: 'No se pudo abrir el archivo. Puede que la plataforma ya no lo ofrezca.',
    },
    panelContacto: {
      titulo: 'Detalles',
      contacto: 'Contacto',
      editar: 'Editar',
      verFicha: 'Ver ficha completa',
      asignacion: 'Agente asignado',
      etiquetas: 'Etiquetas',
      sinEtiquetas: 'El Dueño todavía no creó etiquetas. Se crean en la pantalla Atención.',
      tomar: 'Tomar conversación',
      oportunidades: 'Oportunidad abierta',
      sinOportunidad: 'Esta conversación todavía no tiene una oportunidad abierta.',
      crearOportunidad: 'Crear oportunidad',
      cerrar: 'Cerrar conversación',
      reabrir: 'Reabrir conversación',
    },
    contactos: {
      titulo: 'Contactos',
      descripcion: 'Las personas que te han escrito. Se crean solas con la primera conversación.',
      buscar: 'Buscar por nombre, teléfono o correo',
      vacio: 'Todavía no hay contactos',
      vacioTexto: 'Cada persona que te escriba por cualquiera de tus canales aparecerá aquí.',
      sinResultados: 'Ningún contacto coincide con tu búsqueda.',
      tituloDatos: 'Datos',
      tituloCanales: 'Canales',
      tituloConversaciones: 'Conversaciones',
      tituloOportunidades: 'Oportunidades',
      sinConversaciones: 'No hay conversaciones que puedas ver.',
      sinOportunidades: 'No tiene oportunidades.',
      guardado: 'Contacto guardado.',
      noEncontrado: 'No tienes acceso a este contacto o ya no existe.',
      // Unir dos contactos que son la misma persona
      unir: 'Unir con otro contacto',
      unirTitulo: 'Unir contactos',
      unirAyuda: 'Elige el contacto duplicado. Sus canales, conversaciones y oportunidades pasan a este contacto y el duplicado se borra.',
      unirBuscar: 'Buscar el contacto duplicado',
      unirSinResultados: 'Ningún otro contacto coincide.',
      unirConfirmar: 'Se unirá "{duplicado}" con "{principal}". No se puede deshacer. ¿Continuar?',
      unido: 'Contactos unidos.',
    },
    oportunidades: {
      titulo: 'Oportunidades',
      descripcion: 'Tu embudo de ventas. Cada oportunidad nace de una conversación.',
      vacio: 'Sin oportunidades',
      ayudaCrear: 'Para crear una oportunidad abre una conversación en la bandeja y usa "Crear oportunidad".',
      nueva: 'Nueva oportunidad',
      editar: 'Editar oportunidad',
      campoTitulo: 'Título',
      campoMonto: 'Monto estimado',
      campoMontoFinal: 'Monto final',
      campoMotivo: 'Motivo de la pérdida',
      campoAccion: 'Próxima acción',
      campoFecha: 'Fecha de la próxima acción',
      campoEtapa: 'Etapa',
      campoAgente: 'Agente',
      faltaAccion: 'Escribe la próxima acción: es obligatoria.',
      faltaMonto: 'Para marcarla como Ganada escribe el monto final.',
      faltaMotivo: 'Para marcarla como Perdida escribe el motivo.',
      faltaTitulo: 'Escribe un título.',
      proximaAccion: 'Próxima acción',
    },
    respuestas: {
      titulo: 'Respuestas rápidas',
      descripcion: 'Textos guardados para responder en un toque desde el chat.',
      nueva: 'Nueva respuesta',
      editar: 'Editar respuesta',
      campoTitulo: 'Título',
      campoTexto: 'Texto',
      ayudaVariables: 'Puedes usar {nombre} (nombre del cliente) y {agente} (quien responde).',
      vacio: 'Todavía no hay respuestas rápidas',
      vacioTexto: 'Guarda aquí los mensajes que más repites: saludo, precios, horarios, formas de pago.',
      confirmarBorrar: '¿Borrar esta respuesta rápida?',
    },
    canales: {
      titulo: 'Canales',
      descripcion: 'Las cuentas de tus redes que conectaste en Zernio.',
      tituloCuentas: 'Cuentas conectadas',
      descripcionCuentas: 'Conecta una cuenta nueva o actualiza la lista después de cambiar algo en Zernio.',
      actualizar: 'Actualizar',
      conectar: 'Conectar',
      // Telegram se conecta con un bot y un código
      telegramTitulo: 'Conectar Telegram',
      telegramTexto: 'Telegram funciona con un bot. Envíale este código al bot desde el chat o canal que quieres atender:',
      telegramBot: 'Bot de Zernio:',
      telegramVence: 'El código vence en',
      telegramRevisar: 'Ya envié el código',
      telegramPendiente: 'Todavía no llega el código. Envíalo al bot y vuelve a pulsar el botón.',
      telegramVencido: 'El código venció. Cierra esta ventana y vuelve a pulsar Conectar Telegram.',
      telegramListo: 'Telegram conectado. Ya puedes recibir mensajes de ese canal.',
      conectado: 'Conectada',
      desconectado: 'Desconectada',
      demo: 'Demo',
      sinCuentas: 'Todavía no hay cuentas conectadas.',
      tituloZernio: 'Conexión con Zernio',
      tituloWebhook: 'Webhook',
      descripcionWebhook: 'Registra esta dirección en Zernio para recibir los mensajes al instante.',
      copiar: 'Copiar',
      copiado: 'Copiado',
      tituloDemo: 'Modo demo',
      descripcionDemo: 'Prueba el CRM sin cuenta de Zernio: crea canales de demostración y simula mensajes de clientes.',
      activarDemo: 'Activar modo demo',
      simular: 'Simular mensaje entrante',
      borrarDemo: 'Borrar datos de demostración',
      confirmarBorrarDemo: '¿Borrar los canales de demostración con todas sus conversaciones y contactos de prueba?',
      simulado: 'Llegó un mensaje de demostración. Míralo en la bandeja.',
      sinLlaveTitulo: 'Falta configurar la llave de Zernio',
      sinLlave:
        'Crea tu llave en zernio.com (Dashboard, API Keys) y guárdala en Supabase con el comando de abajo. Mientras tanto el resto del CRM funciona, y puedes usar el modo demo.',
    },
    reportes: {
      titulo: 'Reportes',
      descripcion: 'Cómo va la atención y las ventas en el mes.',
      mes: 'Mes',
      exportar: 'Exportar a Excel',
      conversaciones: 'Conversaciones',
      conversacionesDescripcion: 'Nuevas y cerradas por canal y por día.',
      agentes: 'Por agente',
      agentesDescripcion: 'Conversaciones atendidas, tiempo promedio de primera respuesta y mensajes enviados.',
      oportunidades: 'Oportunidades',
      oportunidadesDescripcion: 'Cantidad y monto por etapa de las creadas en el mes.',
      cerradas: 'Ganadas y perdidas del mes',
      sinDatos: 'No hay datos en este mes.',
      soloTuyos: 'Estás viendo solo tus datos.',
    },
    primerosPasos: {
      titulo: 'Primeros pasos',
      descripcion: 'Completa estas misiones para dejar tu CRM funcionando. Se marcan solas.',
      completo: '¡Listo! Completaste todos los pasos.',
      // `clave` dice cómo se revisa cada misión (no la cambies). Los textos sí.
      misiones: [
        {
          clave: 'datos_negocio',
          titulo: 'Completa los datos de tu negocio',
          ayuda: 'Revisa el nombre de tu negocio y escribe tu nombre y tu teléfono en Configuración.',
          ruta: '/configuracion',
          boton: 'Ir a Configuración',
        },
        {
          clave: 'llave_zernio',
          titulo: 'Configura tu llave de Zernio',
          ayuda: 'Guarda tu llave en Supabase y abre Canales: ahí se comprueba que la API responde.',
          ruta: '/canales',
          boton: 'Ir a Canales',
        },
        {
          clave: 'canal_conectado',
          titulo: 'Conecta tu primer canal',
          ayuda: 'WhatsApp, Instagram, Facebook u otra red, desde la pantalla Canales.',
          ruta: '/canales',
          boton: 'Ir a Canales',
        },
        {
          clave: 'primer_mensaje',
          titulo: 'Recibe tu primer mensaje',
          ayuda: 'Escríbete desde tu celular al canal que conectaste. Aparece en la bandeja en segundos.',
          ruta: '/',
          boton: 'Ir a la bandeja',
        },
        {
          clave: 'primera_respuesta',
          titulo: 'Responde desde el CRM',
          ayuda: 'Abre la conversación y contesta desde aquí.',
          ruta: '/',
          boton: 'Ir a la bandeja',
        },
        {
          clave: 'respuesta_rapida',
          titulo: 'Crea tu primera respuesta rápida',
          ayuda: 'Guarda un saludo o tus precios para responder en un toque.',
          ruta: '/respuestas-rapidas',
          boton: 'Ir a Respuestas rápidas',
        },
        {
          clave: 'oportunidad',
          titulo: 'Convierte una conversación en oportunidad',
          ayuda: 'En el chat, abre Detalles y usa "Crear oportunidad".',
          ruta: '/',
          boton: 'Ir a la bandeja',
        },
      ],
    },
    asistente: {
      titulo: 'Asistente IA',
      descripcion: 'La IA responde sola a tus clientes en todos tus canales. Tu equipo puede detenerla en cualquier conversación.',
      tituloEstado: 'Respuestas automáticas',
      encendida: 'Encendida. La IA responde cada mensaje nuevo de tus clientes.',
      apagada: 'Apagada. Solo responde tu equipo.',
      encender: 'Encender la IA',
      apagar: 'Apagar la IA',
      confirmarEncender: 'La IA empezará a responder sola a tus clientes. ¿La encendemos?',
      tituloInstrucciones: 'Qué debe saber la IA',
      ayudaInstrucciones: 'Escribe lo que la IA necesita para atender bien: qué vendes, precios, horarios, formas de pago, envíos y el tono que quieres. Lo que no esté aquí no lo inventa: le dice al cliente que una persona se lo confirmará.',
      etiquetaInstrucciones: 'Instrucciones para la IA',
      ejemploInstrucciones: 'Ejemplo: Vendemos tortas personalizadas en Quito. La torta para 10 personas cuesta $25 y la de 20 personas $40. Atendemos de lunes a sábado de 9:00 a 18:00. Los pedidos se hacen con 2 días de anticipación. Aceptamos transferencia y efectivo.',
      guardar: 'Guardar instrucciones',
      guardado: 'Instrucciones guardadas.',
      sinInstrucciones: 'Escribe primero las instrucciones para que la IA sepa qué responder.',
      tituloComo: 'Cómo funciona',
      como: [
        'Con la IA encendida, cada mensaje nuevo de un cliente recibe una respuesta automática en segundos.',
        'En el chat, los mensajes de la IA llevan la etiqueta "IA".',
        'La IA mira las fotos que envía el cliente y entiende sus audios: los convierte a texto y la transcripción queda a la vista en el chat.',
        'Cualquier persona del equipo puede pulsar "Detener IA" en una conversación: la IA deja de responder ahí y la conversación queda a su cargo.',
        'Para probarla sin conectar un canal, activa el modo demo en Canales y usa "Simular mensaje entrante".',
      ],
      problema: 'La IA no pudo responder el último mensaje:',
      tituloOpciones: 'Cuándo responde',
      soloFueraDeHorario: 'Solo fuera del horario de atención',
      soloFueraDeHorarioAyuda: 'En tu horario responde tu equipo y la IA cubre el resto del tiempo. El horario se define en la pantalla Atención.',
      traspaso: 'Pasar el chat a una persona',
      traspasoAyuda: 'Si el cliente pide hablar con alguien, tiene un reclamo o la IA no sabe la respuesta, la IA le avisa que lo atenderá una persona, deja de responder ese chat y el equipo recibe un aviso.',
      opcionesGuardadas: 'Opciones guardadas.',
    },
    campanas: {
      titulo: 'Campañas',
      descripcion: 'Envía una plantilla de WhatsApp a muchos contactos a la vez.',
      nueva: 'Nueva campaña',
      vacio: 'Todavía no hay campañas',
      vacioTexto: 'Crea una campaña para enviar una promoción o un aviso a tus contactos de WhatsApp.',
      campoNombre: 'Nombre de la campaña',
      campoPlantilla: 'Plantilla',
      campoEtiqueta: 'A quién se envía',
      todos: 'Todos los contactos de ese número',
      ayudaDatos: 'Estos datos son iguales para todas las personas.',
      crear: 'Crear campaña',
      enviar: 'Enviar ahora',
      actualizar: 'Actualizar',
      borrar: 'Borrar',
      confirmarEnviar: 'Se enviará por WhatsApp a {total} personas y no se puede deshacer. ¿La enviamos?',
      confirmarBorrar: '¿Borrar esta campaña sin enviar?',
      destinatarios: 'personas',
      estados: { borrador: 'Sin enviar', enviando: 'Enviando', enviada: 'Enviada', cancelada: 'Cancelada', fallo: 'Falló' },
      columnas: { entregados: 'Entregados', leidos: 'Leídos', fallidos: 'Fallidos' },
      avisoCosto: 'Meta cobra cada plantilla enviada y los números nuevos tienen un límite diario de personas. Revisa ambos datos en tu panel de Zernio antes de enviar.',
      tituloPlantillas: 'Plantillas de WhatsApp',
      textoPlantillas: 'Las plantillas se crean y se envían a revisión de Meta desde tu panel de Zernio. Aquí aparecen las de tus números conectados.',
      traer: 'Traer plantillas',
      plantillasTraidas: 'Plantillas actualizadas.',
      sinNumero: 'No hay un número de WhatsApp real conectado. Con el modo demo puedes probar con las plantillas de ejemplo.',
      sinPlantillas: 'Todavía no hay plantillas. Pulsa "Traer plantillas" después de crearlas en Zernio.',
      estadosPlantilla: { APPROVED: 'Aprobada', PENDING: 'En revisión', REJECTED: 'Rechazada', PAUSED: 'Pausada', DISABLED: 'Desactivada' } as Record<string, string>,
      noCompatible: 'Usa imagen, botones o datos con nombre: todavía no se puede enviar desde aquí.',
    },
    atencion: {
      titulo: 'Atención',
      descripcion: 'Horario, reparto de conversaciones, recordatorios y etiquetas de tu negocio.',
      guardar: 'Guardar cambios',
      guardado: 'Cambios guardados.',
      tituloHorario: 'Horario de atención',
      textoHorario: 'Sirve para que la IA responda solo cuando tu equipo no está (se activa en Asistente IA).',
      usarHorario: 'Mi negocio tiene un horario de atención',
      dias: ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'],
      abre: 'Abre',
      cierra: 'Cierra',
      zona: 'Zona horaria',
      tituloReparto: 'Reparto de conversaciones',
      reparto: 'Repartir las conversaciones nuevas por turnos',
      repartoAyuda: 'Cada conversación nueva se asigna sola al agente que sigue en el turno. Si no hay agentes activos, queda sin asignar.',
      tituloRecordatorios: 'Recordatorios',
      recordarOportunidades: 'Avisar el día de la próxima acción de cada oportunidad',
      horasSinRespuesta: 'Avisar cuando un cliente lleva sin respuesta',
      horasOpciones: { 0: 'No avisar', 1: '1 hora', 2: '2 horas', 4: '4 horas', 8: '8 horas', 24: '24 horas' } as Record<number, string>,
      tituloEtiquetas: 'Etiquetas',
      textoEtiquetas: 'Sirven para marcar conversaciones (por ejemplo "Interesado" o "Pago pendiente") y filtrarlas en la bandeja.',
      nuevaEtiqueta: 'Nueva etiqueta',
      agregar: 'Agregar',
      sinEtiquetas: 'Todavía no hay etiquetas.',
      confirmarBorrar: '¿Borrar esta etiqueta? Se quita de todas las conversaciones.',
    },
    configuracion: {
      titulo: 'Configuración',
      descripcion: 'Administra tu perfil y los datos de tu negocio.',
    },
    // Paso a paso para conectar Zernio (pantalla Configuración, solo el Dueño)
    guiaIA: {
      titulo: 'Conectar la inteligencia artificial, paso a paso',
      descripcion: 'La IA responde a tus clientes, sugiere respuestas y resume conversaciones. También mira las fotos que envían y entiende sus audios. Para funcionar necesita una llave de Anthropic (Claude) o de OpenAI (ChatGPT).',
      avisoLocal: 'Estás usando la app en tu computador (Supabase local). Aquí la llave va en un archivo de variables que le pasas a las funciones: "npx supabase functions serve --env-file supabase/functions/.env", con una línea ANTHROPIC_API_KEY=tu-llave. Ese archivo no se sube al repositorio.',
      faltaLlave: 'La IA todavía no está conectada: falta guardar la llave. Sigue los pasos de abajo.',
      proveedores: { anthropic: 'Anthropic (Claude)', openai: 'OpenAI (ChatGPT)' },
      pasos: {
        llave: {
          titulo: 'Crea tu llave de IA',
          texto: 'Abre una cuenta en Anthropic o en OpenAI, carga saldo (se paga por uso, aparte de esta app) y crea una llave de API. Se muestra una sola vez: guárdala en un lugar seguro y no la compartas.',
          enlaceAnthropic: 'Crear mi llave de Anthropic',
          enlaceOpenAI: 'Crear mi llave de OpenAI',
        },
        secreto: {
          titulo: 'Guarda la llave de la IA en Supabase y publica las funciones',
          texto: 'La llave nunca se escribe en esta pantalla ni llega al navegador: se guarda en tu proyecto de Supabase. En la terminal, dentro de la carpeta de la app, ejecuta estos comandos con tu llave de Anthropic:',
          openai: 'Si prefieres OpenAI, usa este en lugar del primero:',
          ayuda: 'Si guardas las dos llaves, las respuestas las escribe Anthropic (para elegir OpenAI agrega el secreto IA_PROVEEDOR=openai). Las fotos las entiende cualquiera de las dos. Los audios los convierte a texto OpenAI: para que la IA entienda audios guarda también OPENAI_API_KEY, aunque uses Anthropic.',
          audiosBien: 'La IA puede entender audios (hay una llave de OpenAI).',
          audiosFalta: 'La IA todavía no entiende audios: falta la llave de OpenAI (OPENAI_API_KEY). Mientras tanto, le pide al cliente que escriba o pasa el chat a una persona.',
          bien: 'Hay una llave guardada de',
          falta: 'Todavía no hay ninguna llave de IA guardada (ANTHROPIC_API_KEY u OPENAI_API_KEY).',
        },
        prueba: {
          titulo: 'Comprueba que funciona',
          texto: 'Esta prueba le hace una pregunta corta a la IA. Consume una cantidad mínima de saldo.',
          boton: 'Probar la IA',
          bien: 'La IA respondió bien: la llave funciona.',
        },
        encender: {
          titulo: 'Escribe las instrucciones y enciéndela',
          texto: 'En Asistente IA escribe qué vende tu negocio, precios y horarios, y pulsa "Encender la IA". Los botones "Sugerir con IA" y "Resumir" del chat funcionan desde que la llave está guardada.',
          boton: 'Ir a Asistente IA',
          bien: 'La IA está encendida y responde a tus clientes.',
          falta: 'La IA está apagada: solo responde tu equipo.',
        },
      },
    },
    guiaZernio: {
      titulo: 'Conectar con Zernio, paso a paso',
      descripcion: 'Zernio es el servicio que conecta tus redes (WhatsApp, Instagram, Facebook, Telegram, X, TikTok y Bluesky) con este CRM. Sigue los pasos en orden; cada uno se marca solo cuando queda listo.',
      avisoLocal: 'Estás usando la app en tu computador (Supabase local). Zernio no puede enviarle mensajes a una dirección local: para la prueba real necesitas tu proyecto de Supabase en la nube (README, Paso 1).',
      listo: 'listo',
      copiar: 'Copiar',
      copiado: 'Copiado',
      pasos: {
        cuenta: {
          titulo: 'Crea tu cuenta de Zernio y tu llave',
          texto: 'Crea tu cuenta con un plan que incluya el Inbox (mensajes directos). Luego crea una llave de API: empieza con "sk_" y se muestra una sola vez, así que guárdala.',
          enlaceCuenta: 'Abrir zernio.com',
          enlaceLlave: 'Crear mi llave de API',
        },
        secretos: {
          titulo: 'Guarda la llave en Supabase y publica las funciones',
          texto: 'La llave nunca se escribe en esta pantalla: se guarda en tu proyecto de Supabase. En la terminal, dentro de la carpeta de la app, ejecuta estos dos comandos con tus datos.',
          ayuda: 'Los dos secretos los inventas tú: deben ser largos y al azar (por ejemplo, con "openssl rand -hex 32"). Anótalos: el del webhook lo usas en el paso 3 y el del respaldo en el paso 5.',
          llaveBien: 'La llave de Zernio funciona.',
          llaveFalla: 'La llave está guardada, pero Zernio no responde:',
          llaveFalta: 'Falta guardar la llave de Zernio (ZERNIO_API_KEY).',
          secretoBien: 'El secreto del webhook está guardado.',
          secretoFalta: 'Falta guardar el secreto del webhook (ZERNIO_WEBHOOK_SECRET).',
        },
        webhook: {
          titulo: 'Registra el webhook en Zernio',
          texto: 'El webhook es el aviso que Zernio le envía a tu CRM cada vez que llega un mensaje. En el panel de Zernio crea un webhook con esta dirección:',
          secreto: 'En "Secret" escribe el mismo secreto del webhook que guardaste en el paso 2.',
          eventos: 'Y marca estos eventos:',
          enlace: 'Abrir los webhooks de Zernio',
          bien: 'Ya llegó al menos un aviso de Zernio.',
          falta: 'Todavía no llega ningún aviso. Se marca cuando recibas el primer mensaje (paso 6).',
        },
        canales: {
          titulo: 'Conecta tus canales',
          texto: 'En la pantalla Canales pulsa Conectar WhatsApp, Conectar Instagram o Conectar Facebook. Se abre la página oficial de Zernio; al terminar vuelves aquí con la cuenta en la lista.',
          boton: 'Ir a Canales',
          bien: 'Cuentas conectadas:',
          falta: 'Todavía no hay cuentas conectadas.',
        },
        respaldo: {
          titulo: 'Activa el respaldo de cada 15 minutos',
          texto: 'Si el webhook se cae un rato, el CRM revisa Zernio cada 15 minutos y recupera los mensajes que falten. En Supabase abre SQL Editor y ejecuta esto una sola vez:',
          ayuda: 'Cambia "tu_secreto_del_respaldo" por el mismo valor que pusiste en CRON_SECRET en el paso 2.',
          bien: 'El respaldo ya hizo su primera revisión.',
          falta: 'El respaldo todavía no ha corrido. Después de activarlo, espera hasta 15 minutos.',
        },
        prueba: {
          titulo: 'Haz la prueba real',
          texto: 'Desde tu celular escríbele al canal que conectaste. El mensaje debe aparecer en la Bandeja en segundos. Respóndelo desde el CRM y revisa que te llegue al celular.',
        },
      },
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
