/**
 * Forma de los datos que vienen de la base de datos.
 * Deben coincidir con las tablas de supabase/migrations.
 */

export type Perfil = {
  id: string
  nombre: string | null
  telefono: string | null
  creado_en: string
  actualizado_en: string
}

// ---------------------------------------------------------------
// Multiusuario
// ---------------------------------------------------------------

/** Un negocio del usuario actual, con su rol y permisos (función mis_negocios). */
export type NegocioDelUsuario = {
  id: string
  nombre: string
  rol: string
  rol_nombre: string
  permisos: string[]
}

/** Rol disponible (tabla roles). */
export type Rol = {
  clave: string
  nombre: string
  descripcion: string | null
  orden: number
}

/** Persona del equipo (función listar_equipo). */
export type MiembroEquipo = {
  miembro_id: number
  usuario_id: string
  nombre: string | null
  email: string
  rol: string
  rol_nombre: string
  activo: boolean
  es_yo: boolean
  creado_en: string
}

/** Invitación enviada (tabla invitaciones). */
export type Invitacion = {
  id: string
  negocio_id: string
  email: string
  rol: string
  estado: 'pendiente' | 'aceptada' | 'rechazada' | 'cancelada'
  creado_en: string
  expira_en: string
}

/** Invitación recibida por el usuario actual (función mis_invitaciones). */
export type InvitacionRecibida = {
  id: string
  negocio_id: string
  negocio_nombre: string
  rol_nombre: string
  invitado_por_nombre: string
  creado_en: string
}

/** Aviso de la campana (tabla notificaciones). */
export type Notificacion = {
  id: number
  usuario_id: string
  negocio_id: string | null
  titulo: string
  mensaje: string | null
  enlace: string | null
  leida: boolean
  creado_en: string
}

// ---------------------------------------------------------------
// CRM omnicanal
// ---------------------------------------------------------------

/** Canales incluidos, con el identificador que usa Zernio (X es `twitter`). */
export type Plataforma = 'whatsapp' | 'instagram' | 'facebook' | 'telegram' | 'twitter' | 'tiktok' | 'bluesky'

/** Cuenta conectada en Zernio (tabla canales). Solo la ve el Dueño. */
export type Canal = {
  id: number
  negocio_id: string
  zernio_account_id: string
  plataforma: Plataforma
  nombre: string
  estado: 'conectado' | 'desconectado'
  es_demo: boolean
  actualizado_en: string
}

export type Contacto = {
  id: number
  negocio_id: string
  nombre: string
  telefono: string | null
  email: string | null
  notas: string | null
  creado_en: string
}

/** Cómo se identifica un contacto en una plataforma (tabla contacto_identidades). */
export type Identidad = {
  id: number
  contacto_id: number
  plataforma: Plataforma
  id_en_plataforma: string
  usuario: string | null
}

export type Conversacion = {
  id: number
  negocio_id: string
  canal_id: number
  plataforma: Plataforma
  contacto_id: number
  agente_id: string | null
  estado: 'abierta' | 'cerrada'
  no_leidos: number
  ultimo_mensaje_en: string | null
  ultimo_entrante_en: string | null
  ultimo_texto: string | null
  creado_en: string
  cerrada_en: string | null
  /** Una persona pidió que la IA deje de responder esta conversación. */
  ia_pausada: boolean
  /** Datos del contacto (se piden junto con la conversación). */
  contacto: Pick<Contacto, 'id' | 'nombre' | 'telefono'> | null
}

/** Ajustes de la IA que responde sola a los clientes (pantalla Asistente IA). */
export type AjustesIA = {
  activa: boolean
  instrucciones: string
  ultimo_error: string | null
  ultimo_error_en: string | null
}

export type EstadoMensaje = 'enviando' | 'enviado' | 'entregado' | 'leido' | 'fallo'

export type Adjunto = {
  /** image, video, audio, file, sticker, reaction... */
  tipo: string
  url?: string | null
  mime?: string
  nombre?: string
  emoji?: string
}

export type Mensaje = {
  id: number
  conversacion_id: number
  direccion: 'entrante' | 'saliente'
  texto: string | null
  adjuntos: Adjunto[]
  estado: EstadoMensaje
  autor_id: string | null
  /** Lo escribió la IA que responde sola. */
  es_ia: boolean
  idempotency_key: string | null
  error: string | null
  creado_en: string
}

export type Etapa = 'nueva' | 'contactado' | 'propuesta' | 'ganada' | 'perdida'

export type Oportunidad = {
  id: number
  negocio_id: string
  contacto_id: number
  conversacion_id: number | null
  titulo: string
  etapa: Etapa
  monto_estimado: number
  monto_final: number | null
  motivo_perdida: string | null
  agente_id: string
  proxima_accion: string
  fecha_proxima_accion: string | null
  creado_en: string
  cerrada_en: string | null
  contacto?: Pick<Contacto, 'id' | 'nombre'> | null
}

export type RespuestaRapida = {
  id: number
  negocio_id: string
  titulo: string
  texto: string
}

/** Persona a la que se puede asignar una conversación (función agentes_del_negocio). */
export type Agente = {
  usuario_id: string
  nombre: string
  rol: string
  activo: boolean
}

/** Misiones de la guía de inicio (función datos_guia). */
export type DatosGuia = Record<string, boolean>

/** Estado de la conexión con Zernio (función del servidor zernio-canales). */
export type EstadoZernio = {
  llave_configurada: boolean
  secreto_webhook_configurado: boolean
  respaldo_configurado: boolean
  url_webhook: string
  api: { ok: boolean; error: string | null }
  integracion: {
    perfil_creado: boolean
    llave_verificada_en: string | null
    ultima_sincronizacion_en: string | null
    ultimo_error: string | null
    ultimo_evento_en: string | null
    eventos_con_error: number
    hay_demo: boolean
  }
}

export type FilaReporteConversaciones = { dia: string; plataforma: Plataforma; nuevas: number; cerradas: number }
export type FilaReporteAgentes = { agente_id: string; nombre: string; atendidas: number; enviados: number; primera_respuesta_seg: number | null }
export type ReporteOportunidades = {
  etapas: { etapa: Etapa; cantidad: number; monto: number }[]
  cerradas: { id: number; titulo: string; contacto: string; etapa: Etapa; monto: number; motivo: string | null; agente: string; fecha: string }[]
}
