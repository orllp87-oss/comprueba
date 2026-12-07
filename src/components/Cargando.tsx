/** Indicador de carga a pantalla completa. */
export function Cargando() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-fondo" aria-label="Cargando">
      <span className="size-7 animate-spin rounded-full border-[3px] border-primario/20 border-t-primario" />
    </div>
  )
}
