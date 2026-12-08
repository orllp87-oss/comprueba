# Reglas de Viviendo de IA — app-base

Esta es la plantilla maestra. Todas las apps que vende Viviendo de IA nacen de aquí.
Claude Code debe seguir estas reglas en cada app.

## Stack fijo (no cambiar)
- React + Vite + TypeScript
- Tailwind CSS
- Supabase (base de datos y login)
- IA: OpenAI o Anthropic, siempre desde una función del servidor, nunca desde el navegador

## Personalización (white-label)
- TODO lo que cambia por cliente va en `src/config.ts`:
  nombre del negocio, logo, colores, textos, moneda, idioma, datos de contacto.
- Nunca escribir nombres, colores o textos de un negocio directo en los componentes.
- Objetivo: que el comprador cambie la marca de la app en menos de 5 minutos.

## Diseño fijo (igual en TODAS las apps)
Todas las apps de Viviendo de IA deben verse como una misma familia.
No se inventa un diseño nuevo en cada app.

### Archivos protegidos: no rediseñar
Estos archivos se heredan de app-base y NO se cambian en las apps
(solo se corrigen errores o se mejoran en app-base para todas):
- `src/pages/Login.tsx`, `src/pages/Registro.tsx`, `src/pages/acceso.css` (login deslizante de la marca)
- `src/components/Layout.tsx`, `src/components/MenuLateral.tsx`, `src/components/Logo.tsx`
- `src/lib/tema.ts`, `src/index.css`
- `public/logo.svg`
- Base multiusuario (ver "Multiusuario, roles y permisos"):
  `supabase/migrations/20261128205653_multiusuario_roles.sql`, `supabase/functions/invitar-miembro/`,
  `src/lib/negocio.tsx`, `src/lib/equipo.ts`, `src/lib/notificaciones.ts`, `src/lib/exportar.ts`, `src/lib/roles.ts`,
  `src/components/Rutas.tsx`, `src/components/Campana.tsx`, `src/components/BotonesExportar.tsx`,
  `src/components/SinNegocio.tsx`, `src/components/InvitacionesPendientes.tsx`,
  `src/pages/Equipo.tsx`, `src/pages/Bienvenida.tsx`

### Marca oficial: VIA – Viviendo de IA
Todas las apps salen por defecto con esta marca (el comprador la cambia en `config.ts`):
- Logo: `public/logo.svg` (VIA en morado degradado). No crear otro logo.
- Colores (en `config.colores`):
  - primario `#7A0BC0` (morado VIA) · secundario `#A100F2` (morado brillante)
  - fondo `#F5F5F7` · menú `#FFFFFF` · texto del menú `#1D1D1F`
- Degradados: siempre de `primario` a `secundario`, y solo en superficies destacadas
  (la tarjeta del Asistente en el Panel y el login). Nunca en botones ni tarjetas comunes.

### Estilo visual (inspirado en Apple)
Luminoso, con mucho espacio en blanco, títulos grandes y el color de la marca solo en las acciones.
- Fondo gris muy claro (`bg-fondo`) y superficies blancas encima. Menú lateral blanco.
- Tarjetas: `rounded-tarjeta` (28px), blancas, **sin bordes ni sombras** (componente `Tarjeta`).
- Botones: píldora (`rounded-full`). Principal = color de la marca; secundario = gris `bg-lavado`.
  Tamaños de `Boton`: `chico` (en listas), `normal`, `grande` (al lado de un campo).
- Campos y listas desplegables: fondo `bg-lienzo`, sin borde, `rounded-control` (12px).
- Títulos de pantalla de 32–40px en negrita con letras juntas (`EncabezadoPagina`);
  títulos de tarjeta de 21px; texto de 15–17px.
- Neutros del sistema (en `src/index.css`): `text-tinta`, `text-tinta-suave`, `bg-lienzo`,
  `bg-lavado`, `divide-linea`. No usar grises de Tailwind (`slate-*`, `gray-*`).
- Separar con espacio y cambios de fondo, no con bordes. Las líneas finas (`divide-linea`)
  solo dentro de listas.
- Cifras con la clase `cifras` (números alineados).
- Evitar: etiquetas en MAYÚSCULAS, textos unidos con "·", flechas "→" en botones o enlaces,
  sombras en tarjetas y radios menores a 10px en elementos que se tocan.
- Login y registro: pantalla deslizante de `src/pages/Login.tsx` (un solo componente
  para /login y /registro). No crear otras pantallas de acceso.
- No agregar botones de redes sociales (Google, Facebook, etc.) en el login
  salvo que se configuren de verdad en Supabase.

### Marca
- Nombre, logo, colores, textos, moneda y nombres de los roles salen SOLO de `src/config.ts`.
- No crear logos, paletas de colores, tipografías ni estilos nuevos.
- No usar colores fijos (ej. `bg-blue-500`, `#123456`) en las pantallas:
  usar los colores del tema que ya existen.

### Componentes obligatorios
Para construir pantallas nuevas, reutilizar siempre los componentes existentes:
- `Boton`, `Campo`, `Selector`, `Tarjeta`, `Aviso`, `Cargando`, `EncabezadoPagina`, `Iconos`
- `BotonesExportar` para todo listado que se pueda descargar (Excel y PDF con la marca).
- `RequierePermiso` para pantallas que solo ven algunos roles.
- Cada pantalla nueva empieza con `EncabezadoPagina` y va dentro de `Layout`.
- Si falta un componente (ej. tabla, modal), crearlo en `src/components/`
  con el mismo estilo de los existentes, y anotar en el commit que conviene
  pasarlo a app-base.

### Qué SÍ cambia en cada app
- Las pantallas propias de la app en `src/pages/` (ej. Propiedades, Visitas).
- Las opciones del menú lateral (se agregan en la lista del menú, sin cambiar su diseño).
- Los textos nuevos, que se agregan en `config.ts` dentro de `textos`.
- Las tablas en `supabase/migrations` y los datos de ejemplo en `seed.sql`.
- Sus roles y permisos (ver abajo). Es lo ÚNICO que cada app define del sistema de equipo.

## Multiusuario, roles y permisos
app-base ya trae todo el sistema de equipo. **Cada app solo define sus roles y permisos**
y protege sus tablas con el mismo patrón. No se reescribe nada de lo que ya existe.

### Cómo funciona
- Quien se registra crea su **negocio** (tabla `negocios`) y queda como **Dueño**.
- Las personas de cada negocio están en `miembros` (`negocio_id`, `usuario_id`, `rol`, `activo`).
  Una persona puede estar en varios negocios; el menú lateral muestra un selector.
- Los permisos de cada rol están en `permisos_rol` (formato `tema.accion`, ej. `visitas.editar`).
- Roles base: `dueno` (obligatorio, no se borra), `admin`, `miembro`.
  Permisos base: `negocio.editar`, `equipo.ver`, `equipo.gestionar`, `productos.ver`,
  `productos.editar`, `datos.exportar`.
- La seguridad real está en la base de datos (RLS). La pantalla solo oculta botones.
- Reglas del equipo (ya validadas en SQL): nadie cambia su propio rol ni se desactiva;
  solo un Dueño toca a otro Dueño; siempre queda al menos un Dueño activo.
- Invitaciones: la pantalla Equipo llama a la función del servidor `invitar-miembro`,
  que crea la invitación y envía el correo. Quien no tiene cuenta llega a `/bienvenida`,
  crea su contraseña y entra. Quien ya tiene cuenta recibe un aviso en la campana y acepta en el Panel.

### 1) Definir los roles y permisos de la app
Crear una migración con `npx supabase migration new roles_y_permisos` y escribir:
```sql
-- Roles propios de la app (además de dueno, admin y miembro)
insert into public.roles (clave, nombre, descripcion, orden) values
  ('agente', 'Agente', 'Atiende clientes y agenda visitas.', 3)
on conflict (clave) do nothing;

-- Qué puede hacer cada rol (agregar también los permisos al dueño y al admin)
insert into public.permisos_rol (rol, permiso) values
  ('dueno',  'visitas.ver'), ('dueno',  'visitas.editar'),
  ('admin',  'visitas.ver'), ('admin',  'visitas.editar'),
  ('agente', 'visitas.ver'), ('agente', 'visitas.editar'),
  ('miembro','visitas.ver')
on conflict do nothing;
```
- Para quitar un permiso base a un rol: `delete from public.permisos_rol where rol = 'miembro' and permiso = 'equipo.ver';`
- El rol `dueno` debe tener TODOS los permisos de la app.
- El nombre y la descripción que se VEN de cada rol salen de `config.ts > roles`
  (ej. `agente: { nombre: 'Agente', descripcion: 'Atiende clientes y agenda visitas.' }`).
  El de la migración es solo el respaldo. `src/lib/roles.ts` ya los aplica en Equipo, el menú,
  las invitaciones y la campana: no mostrar `rol_nombre` de otra forma.

### 2) Toda tabla nueva del negocio sigue este patrón
```sql
create table public.visitas (
  id         bigint generated always as identity primary key,
  negocio_id uuid not null references public.negocios (id) on delete cascade,
  -- ...columnas propias...
  creado_en  timestamptz not null default now()
);
create index visitas_negocio_idx on public.visitas (negocio_id);

alter table public.visitas enable row level security;

create policy "Ver visitas de mi negocio" on public.visitas for select to authenticated
  using (negocio_id in (select privado.negocios_con_permiso('visitas.ver')));
create policy "Crear visitas" on public.visitas for insert to authenticated
  with check (negocio_id in (select privado.negocios_con_permiso('visitas.editar')));
create policy "Editar visitas" on public.visitas for update to authenticated
  using (negocio_id in (select privado.negocios_con_permiso('visitas.editar')))
  with check (negocio_id in (select privado.negocios_con_permiso('visitas.editar')));
create policy "Borrar visitas" on public.visitas for delete to authenticated
  using (negocio_id in (select privado.negocios_con_permiso('visitas.editar')));

revoke all on public.visitas from anon, authenticated;
grant select, insert, update, delete on public.visitas to authenticated;
```
- Siempre `negocio_id`, RLS activado, políticas con `privado.negocios_con_permiso(...)` y GRANT explícito
  (las tablas nuevas no se exponen solas a la API).
- Funciones SQL disponibles para validar el rol: `privado.negocios_con_permiso(permiso)`,
  `privado.negocios_del_usuario()`, `privado.tiene_permiso(negocio, permiso)`,
  `privado.es_miembro(negocio)`, `privado.rol_en(negocio)` y `privado.exigir_permiso(negocio, permiso)`
  (corta con error claro; úsala al inicio de funciones propias).
- Funciones con lógica especial: crearlas en el esquema `privado` como `security definer`,
  validar con `privado.exigir_permiso(...)` y exponerlas con un atajo `security invoker` en `public`
  (mismo patrón que `invitar_miembro` en la migración base).

### 3) En las pantallas
```tsx
const { negocio, puede } = useNegocio()          // src/lib/negocio.tsx
supabase.from('visitas').select('*').eq('negocio_id', negocio.id)   // filtrar SIEMPRE por negocio
{puede('visitas.editar') && <Boton>Nueva visita</Boton>}            // ocultar lo que no aplica
<RequierePermiso permiso="visitas.ver"><Visitas /></RequierePermiso>  // pantalla completa
```
- Al insertar, enviar `negocio_id: negocio.id`.
- En el menú lateral, agregar `permiso: 'visitas.ver'` a la opción para ocultarla a quien no lo tiene.

### 4) Notificaciones (campana)
Se crean en la base de datos, desde funciones o triggers propios:
```sql
perform privado.notificar(usuario_id, negocio_id, 'Título', 'Mensaje', '/visitas');
perform privado.notificar_con_permiso(negocio_id, 'visitas.editar', 'Nueva visita', 'Para mañana', '/visitas');
```
- `enlace` solo acepta rutas internas (empiezan con `/`). La campana se actualiza en vivo.

### 5) Exportar listados
```tsx
<BotonesExportar
  titulo="Visitas" archivo="visitas" filas={visitas}
  columnas={[
    { titulo: 'Cliente', valor: (v) => v.cliente, ancho: 28 },
    { titulo: 'Fecha', valor: (v) => v.fecha, tipo: 'fecha' },
    { titulo: 'Monto', valor: (v) => v.monto, tipo: 'moneda' },
  ]}
/>
```
- Ponerlo en `acciones` de `EncabezadoPagina`. Sale con logo, nombre y colores de `config.ts`.
- Solo se muestra con el permiso `datos.exportar`.

### 6) Datos de ejemplo
- `seed.sql` es SOLO para local. Usar `pg_temp.crear_usuario_demo(...)` del seed base y
  crear los datos con el `negocio_id` del "Negocio de ejemplo". Agregar un usuario de prueba por rol nuevo.

## Seguridad
- Nunca subir llaves reales ni el archivo `.env`.
- Toda variable nueva se agrega vacía en `.env.example` con un comentario.
- Toda tabla con datos de un negocio lleva `negocio_id` y RLS con permisos (ver arriba).
- Nunca usar `user_metadata` para decidir permisos: los permisos salen de `miembros` y `permisos_rol`.
- En producción mantener activado "Confirm email" en Supabase: aceptar invitaciones exige un correo confirmado.

## Calidad
- Código simple, ordenado y comentado en español: el comprador no es experto.
- Cada app incluye: README en español, migraciones SQL en `supabase/migrations`
  y datos de ejemplo en `supabase/seed.sql`.
- La app debe funcionar con `npm install` y `npm run dev` sin pasos extra.
- Diseño responsive (celular y computador).
- Pruebas en el navegador con Playwright en `e2e/` (`npm run test:e2e`). Cada app:
  agrega sus pantallas a `e2e/barrido.spec.ts`, sus roles a `e2e/ayuda.ts` (USUARIOS) y una prueba
  por cada criterio de aceptación de su PRD. Reutilizar `test` (revisa la consola), `entrar()` y
  `sinDesbordes()` de `e2e/ayuda.ts`. Cada prueba deja los datos como estaban.

## Estructura de carpetas
```
src/
  config.ts        <- personalización del negocio
  components/      <- componentes reutilizables
  pages/           <- pantallas
  lib/             <- conexión a Supabase, IA, negocio activo, equipo, exportar
supabase/
  migrations/      <- tablas, roles y permisos
  functions/       <- funciones del servidor (invitar-miembro y las de cada app)
  templates/       <- correos de Supabase Auth (invitación)
  seed.sql         <- datos de ejemplo (solo local)
e2e/               <- pruebas en el navegador (Playwright)
marca/             <- archivos originales de la marca (no se publican)
```

## Al terminar una app
1. Revisar que `.env` no esté en el repo.
2. Actualizar el README con lo que hace la app y cómo instalarla.
3. Probar los permisos con un usuario de prueba por rol (seed.sql).
4. Correr `npx supabase db advisors` sin problemas de seguridad.
5. Probar `npm run build` sin errores.
6. Correr `npm run test:e2e` sin fallas y revisar a ojo las capturas de `e2e/capturas/`.

---

# Esta app: Tratto (CRM omnicanal con Zernio)

Lo de arriba son las reglas de app-base. Esto es lo propio de esta app (PRD: MVP v1).

- **Roles:** `dueno` y `agente`. Permisos: `conversaciones.ver`, `conversaciones.todas`, `respuestas.editar`,
  `canales.ver`, `reportes.ver`, `campanas.gestionar`, `etiquetas.editar`, `conexiones.gestionar` (más los base). El Agente ve solo sus conversaciones y las sin asignar (RLS).
- **Canales:** WhatsApp, Instagram, Facebook, Telegram, X (`twitter`), TikTok y Bluesky. La lista vive en tres sitios que deben coincidir:
  `PLATAFORMAS` en `supabase/functions/_compartido/zernio.ts`, los `check` de la migración `*_mas_canales.sql` y `canalesNombres` en `src/config.ts`
  (más su logo en `IconoCanal`). Las ventanas para responder están en `privado.exigir_ventana` y en `ventanaDeRespuesta` (`src/lib/crm.ts`).
- **Zernio y la IA se llaman solo desde `supabase/functions`.** Antes de tocar algo de Zernio consulta
  <https://docs.zernio.com>: no inventes rutas, campos ni eventos. Lo común está en `supabase/functions/_compartido/zernio.ts`.
- **Conversaciones y mensajes no se escriben desde el navegador.** Se usan las funciones SQL de
  `supabase/migrations/*_crm_funciones.sql` (tomar, asignar, cerrar, `preparar_envio`...) y las `zernio_*`,
  que solo puede llamar el servidor.
- **Nunca enviar dos veces:** cada mensaje lleva `idempotency_key`; ante un 500 se consulta antes de reintentar.
- **Datos de la app en el navegador:** `src/lib/crm.ts`. Conversaciones en vivo: `src/lib/bandeja.tsx` (`useBandeja()`).
- **Componentes de esta app que conviene pasar a app-base:** `Modal`, `Tabla`, `AreaTexto`, `EstadoVacio`, `BotonExcel`
  (los mismos de agenda-reservas).
- **Pruebas:** `npm test` (servidor y base de datos, con un Zernio falso en `pruebas/zernio-falso.ts`) y
  `npm run test:e2e` (navegador). Las dos necesitan `npx supabase functions serve --env-file pruebas/funciones.env`.
- **La IA responde sola** (pantalla Asistente IA, tabla `ajustes_ia`): el servidor contesta cada mensaje nuevo del cliente
  (`supabase/functions/_compartido/responder-ia.ts`, llamado desde `zernio-webhook`, `zernio-respaldo` e `ia-responder` para la demo).
  "Detener IA" en el chat pone `conversaciones.ia_pausada` y deja la conversación con quien lo pidió. Los mensajes de la IA llevan `mensajes.es_ia`.
  En las pruebas la IA es simulada (`ANTHROPIC_BASE_URL` en `pruebas/funciones.env`).
- **Conexiones (módulo común, va igual en app-base):** migración `*_conexiones.sql` (llaves de API con huella, `webhooks_salientes`,
  `eventos_salientes`, `entregas_webhook`, `actividad_externa`), función `supabase/functions/api/` (se entra con `Authorization: Bearer via_...`),
  pantalla `src/pages/Conexiones.tsx` y componente `ActividadExterna`. Para avisar algo: `perform privado.emitir_evento(negocio, 'tipo', datos)`
  con `datos.contacto = { nombre, telefono, email }`. Lo propio de Tratto está en `*_conexiones_tratto.sql` (sus eventos,
  `conexion_vincular_contacto` y `zernio_preparar_envio_api` para `POST /mensajes`). Permiso: `conexiones.gestionar`.
- **Fotos y audios:** `supabase/functions/_compartido/medios.ts` descarga los adjuntos del cliente; las fotos van a la IA como imagen y los audios
  se transcriben con OpenAI (`OPENAI_API_KEY`, también con Anthropic) y quedan en `mensajes.adjuntos[].transcripcion`.
  La guía para conectar la llave está en `src/components/GuiaIA.tsx` (pantallas Asistente IA y Configuración).
- **Versión 2 (construida, migración `*_version_2.sql`):** plantillas de WhatsApp (`plantillas_whatsapp`, las trae `zernio-campanas`),
  adjuntos salientes (depósito privado `adjuntos`, ruta `<negocio>/<conversación>/<archivo>`), etiquetas, campañas (`campanas`, se envían
  una sola vez por `POST /v1/broadcasts`), horario y reparto (`ajustes_atencion`), traspaso de la IA (marca `[PERSONA]` en `responder-ia.ts`,
  `conversaciones.pide_persona`), recordatorios (`privado.enviar_recordatorios`, cada hora) y `unir_contactos`.
  Permisos nuevos del Dueño: `campanas.gestionar` y `etiquetas.editar`. `preparar_envio` acepta un adjunto o una plantilla.
- **Componente nuevo que conviene pasar a app-base:** `Interruptor`.
- **Todavía no (no construir sin pedirlo):** comentarios de publicaciones, crear plantillas desde la app y plantillas con imagen o botones con datos.
