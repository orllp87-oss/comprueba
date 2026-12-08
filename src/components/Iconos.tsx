/**
 * Íconos usados en la app. Salen de Lucide (https://lucide.dev/icons);
 * los logos de las redes, de Simple Icons (al final del archivo).
 * Para agregar uno: búscalo en lucide.dev, impórtalo aquí abajo y crea su
 * `Icono...` con `icono(...)`. Las pantallas usan siempre estos nombres, así
 * que para cambiar un ícono en toda la app basta cambiarlo en este archivo.
 */
import {
  Bell, ChartColumn, Check, ChevronDown, ChevronLeft, Clock, Copy, Download, Flag, Funnel, Inbox, Info, LayoutGrid, Link2, LogOut, Megaphone, Menu, Paperclip, Plus, Radio, Search, Send, SlidersHorizontal, Sparkles, Store, Tag, User, Users, Volume2, VolumeX, X, Zap,
  type LucideIcon,
} from 'lucide-react'
import { siBluesky, siFacebook, siInstagram, siTelegram, siTiktok, siWhatsapp, siX } from 'simple-icons'

type Props = { className?: string }

/** Grosor del trazo de todos los íconos. */
const GROSOR = 1.8

/** Crea un ícono de la app a partir de uno de Lucide, con su tamaño por defecto. */
function icono(Dibujo: LucideIcon, porDefecto = 'size-5') {
  return function Icono({ className = porDefecto }: Props) {
    return <Dibujo className={className} strokeWidth={GROSOR} aria-hidden />
  }
}

export const IconoPanel = icono(LayoutGrid)
export const IconoChispa = icono(Sparkles)
export const IconoAjustes = icono(SlidersHorizontal)
export const IconoSalir = icono(LogOut)
export const IconoMenu = icono(Menu, 'size-6')
export const IconoCerrar = icono(X, 'size-6')
export const IconoEnviar = icono(Send)
export const IconoCampana = icono(Bell)
export const IconoEquipo = icono(Users)
export const IconoDescargar = icono(Download)
export const IconoNegocio = icono(Store)
export const IconoFlechaAbajo = icono(ChevronDown, 'size-4')

// Íconos de esta app (CRM)
export const IconoBandeja = icono(Inbox)
export const IconoPersona = icono(User)
export const IconoEmbudo = icono(Funnel)
export const IconoRayo = icono(Zap)
export const IconoCanales = icono(Radio)
export const IconoGrafico = icono(ChartColumn)
export const IconoBandera = icono(Flag)
export const IconoCheck = icono(Check)
export const IconoMas = icono(Plus)
export const IconoAnterior = icono(ChevronLeft)
export const IconoBuscar = icono(Search)
export const IconoCopiar = icono(Copy)
export const IconoSonido = icono(Volume2)
export const IconoSonidoApagado = icono(VolumeX)
export const IconoClip = icono(Paperclip)
export const IconoInfo = icono(Info)
export const IconoMegafono = icono(Megaphone)
export const IconoEnlace = icono(Link2)
export const IconoReloj = icono(Clock)
export const IconoEtiqueta = icono(Tag)

/**
 * Logos oficiales de cada red, con su color de marca
 * (de Simple Icons: https://simpleicons.org).
 */
const LOGOS: Record<string, { nombre: string; trazo: string; color: string }> = {
  whatsapp: { nombre: siWhatsapp.title, trazo: siWhatsapp.path, color: `#${siWhatsapp.hex}` },
  instagram: { nombre: siInstagram.title, trazo: siInstagram.path, color: `#${siInstagram.hex}` },
  facebook: { nombre: siFacebook.title, trazo: siFacebook.path, color: `#${siFacebook.hex}` },
  telegram: { nombre: siTelegram.title, trazo: siTelegram.path, color: `#${siTelegram.hex}` },
  twitter: { nombre: siX.title, trazo: siX.path, color: `#${siX.hex}` },
  tiktok: { nombre: siTiktok.title, trazo: siTiktok.path, color: `#${siTiktok.hex}` },
  bluesky: { nombre: siBluesky.title, trazo: siBluesky.path, color: `#${siBluesky.hex}` },
}

/**
 * Logo del canal (WhatsApp, Instagram, Facebook, Telegram, X, TikTok o Bluesky) en un círculo neutro.
 * Es la única excepción a "solo colores del tema": cada logo va con el color
 * de su red para reconocer el canal de un vistazo.
 */
export function IconoCanal({ plataforma, className = 'size-7' }: { plataforma: string; className?: string }) {
  const logo = LOGOS[plataforma]
  return (
    <span
      title={logo?.nombre ?? plataforma}
      role="img"
      aria-label={logo?.nombre ?? plataforma}
      className={`inline-flex shrink-0 items-center justify-center rounded-full bg-lienzo text-tinta ${className}`}
    >
      {logo && (
        <svg viewBox="0 0 24 24" className="size-[52%]" fill={logo.color} aria-hidden>
          <path d={logo.trazo} />
        </svg>
      )}
    </span>
  )
}
