![image alt](https://github.com/Viviendo-de-IA/trattovia/blob/118b7583e5143a900414d6132c4a08a2684f23b5/Logo%20tratto.png)

# app-base · Viviendo de IA

Plantilla maestra de las apps de Viviendo de IA. Es una app web lista para personalizar con la marca de cualquier negocio:

- **Login y registro** de usuarios (Supabase Auth). Quien se registra crea su negocio y queda como **Dueño**.
- **Multiusuario con roles**: cada negocio tiene su equipo (Dueño, Administrador, Miembro…) y **solo ve sus propios datos**. Los permisos se validan en la base de datos.
- **Equipo**: invitar personas por correo, cambiar su rol y desactivarlas.
- **Campana de notificaciones** dentro de la app, con avisos en vivo.
- **Exportar listados** a Excel y PDF con el logo y los colores de la marca.
- **Menú lateral** y diseño responsive (celular y computador).
- **Panel principal** con un resumen del negocio (lee la tabla `productos`).
- **Asistente IA**: un chat que responde con Claude (Anthropic) u OpenAI. La llave de la IA vive en el servidor, **nunca en el navegador**.
- **Configuración**: perfil, contraseña y nombre del negocio.
- **Marca en un solo archivo**: nombre, logo, colores, textos, moneda e idioma en `src/config.ts`.

Hecha con React + Vite + TypeScript + Tailwind CSS + Supabase.

---

## Requisitos

- [Node.js](https://nodejs.org) 22 o superior (descarga la versión "LTS").
- Una cuenta gratis en [Supabase](https://supabase.com).
- Una llave de IA: [Anthropic](https://console.anthropic.com) u [OpenAI](https://platform.openai.com/api-keys) (solo para el asistente).
- Opcional, para probar todo en tu computador: [Docker Desktop](https://www.docker.com/products/docker-desktop/).

## Cómo obtener tu copia

1. Acepta la invitación que llegó a tu correo de GitHub.
2. En esta página pulsa el botón verde **"Use this template" → "Create a new repository"**.
3. Elige tu cuenta, ponle un nombre y márcalo como **Private**.

## Instalación

```bash
git clone https://github.com/TU-USUARIO/TU-REPO.git
cd TU-REPO
npm install
npm run dev
```

Abre <http://localhost:5173>. Verás la pantalla **"Falta conectar Supabase"**: es normal, sigue el paso 1 (en la nube) o "Probar en tu computador".

---

## Probar en tu computador (Supabase local)

Con Docker Desktop abierto:

```bash
npx supabase start
```

La primera vez tarda unos minutos. Al terminar crea las tablas y carga los datos de ejemplo.
Crea el archivo `.env` con estos datos (son las llaves de prueba de Supabase local):

```
VITE_SUPABASE_URL=http://127.0.0.1:54321
VITE_SUPABASE_PUBLISHABLE_KEY=   <- la "Publishable key" que muestra `npx supabase status`
```

Luego `npm run dev` y entra con un usuario de prueba (todos con la contraseña `Demo-1234`):

| Correo | Rol en "Negocio de ejemplo" |
| --- | --- |
| `dueno@ejemplo.test` | Dueño |
| `admin@ejemplo.test` | Administrador |
| `miembro@ejemplo.test` | Miembro |
| `otro@ejemplo.test` | Dueño de "Otro negocio" (para ver que cada negocio solo ve lo suyo) |

- **Supabase Studio** (ver y editar las tablas): <http://127.0.0.1:54323>
- **Correos de prueba** (invitaciones, recuperar contraseña): <http://127.0.0.1:54324>
- Volver a los datos de ejemplo: `npx supabase db reset`. Apagar: `npx supabase stop`.

> Estos usuarios de prueba existen **solo en tu computador**. `supabase/seed.sql` nunca se ejecuta en la nube.

---

## Paso 1 · Conectar Supabase en la nube (5 minutos)

1. En [supabase.com](https://supabase.com) crea un proyecto nuevo.
2. Copia el archivo `.env.example` y renómbralo a `.env`.
3. En Supabase ve a **Project Settings → API Keys** y copia en tu `.env`:
   - la **URL del proyecto** → `VITE_SUPABASE_URL`
   - la **Publishable key** (empieza con `sb_publishable_`) → `VITE_SUPABASE_PUBLISHABLE_KEY`
4. **Crea las tablas.** La forma más fácil:
   ```bash
   npx supabase login
   npx supabase link --project-ref TU-PROJECT-REF
   npx supabase db push
   ```
   `TU-PROJECT-REF` es el código de tu proyecto: lo ves en la URL del panel de Supabase
   (`supabase.com/dashboard/project/TU-PROJECT-REF`). Si la terminal pregunta si aplicar el cambio, escribe `y` y Enter.
   (O en **SQL Editor** pega y ejecuta, en orden, cada archivo de `supabase/migrations/`.)
   **No** ejecutes `supabase/seed.sql` en la nube: es solo para pruebas locales.
5. En **Authentication → URL Configuration**:
   - **Site URL**: `http://localhost:5173`
   - **Redirect URLs**: agrega `http://localhost:5173/**` (lo necesitan las invitaciones).
6. Detén la app (Ctrl + C) y vuelve a ejecutar `npm run dev`.

Listo: crea tu cuenta en la pantalla de registro. Al registrarte se crea tu negocio y quedas como Dueño.

> **Productos:** la app trae una tabla `productos` de ejemplo. Para cargar los tuyos usa
> **Table Editor → productos** y pon en `negocio_id` el id de tu negocio (lo ves en la tabla `negocios`).

> **Confirmación por correo:** por defecto Supabase envía un correo para confirmar cada cuenta nueva.
> Mantenla activada en producción: aceptar invitaciones exige un correo confirmado.

## Paso 2 · Publicar las funciones del servidor (IA e invitaciones)

La IA y el envío de invitaciones funcionan con funciones del servidor (`supabase/functions`). Súbelas una sola vez:

```bash
npx supabase secrets set ANTHROPIC_API_KEY=tu-llave-de-anthropic
npx supabase functions deploy
```

- Cuando la terminal pregunte si quieres aplicar el cambio en tu proyecto, escribe `y` y Enter.
- ¿Prefieres OpenAI? Usa `npx supabase secrets set OPENAI_API_KEY=tu-llave-de-openai`. Con una llave basta.
- Si cargas las dos, se usa Anthropic. Para elegir OpenAI: `npx supabase secrets set IA_PROVEEDOR=openai`.

Abre **Asistente IA** en el menú y haz una pregunta. 🎉

## Paso 3 · Invitaciones por correo (SMTP)

El correo que trae Supabase **solo llega a los miembros de tu equipo de Supabase** y tiene un límite muy bajo por hora.
Para invitar a cualquier persona:

1. Crea una cuenta en un servicio de correo (por ejemplo [Resend](https://resend.com)) y verifica tu dominio.
2. En Supabase ve a **Authentication → Emails → SMTP Settings** y pega los datos del servicio.
3. En **Authentication → Emails → Invite user** pega el contenido de `supabase/templates/invitacion.html`
   (el correo de invitación en español).

En local no hace falta: los correos se ven en <http://127.0.0.1:54324>.

---

## Equipo, roles y permisos

- **Dueño**: control total, incluido nombrar o desactivar a otros dueños.
- **Administrador**: invita, cambia roles y desactiva (menos a los dueños); edita datos y exporta.
- **Miembro**: consulta la información del negocio.

Reglas que valida la base de datos: nadie cambia su propio rol ni se desactiva, solo un Dueño
toca a otro Dueño y el negocio siempre conserva un Dueño activo.

Una persona puede pertenecer a varios negocios (por ejemplo, un contador invitado por dos clientes):
en el menú lateral aparece un selector para cambiar de negocio.

**¿Quieres otro nombre para un rol?** (ej. "Socio" en vez de "Administrador"). Cámbialo en `roles`
dentro de `src/config.ts`: se ve igual en Equipo, el menú lateral, las invitaciones y los avisos de la
campana. No hace falta tocar la base de datos.

**¿Tu app necesita otros roles?** (ej. Agente, Vendedor). Se agregan en una migración, sin tocar el
resto, y su nombre en `roles` de `src/config.ts`: la guía paso a paso está en `CLAUDE.md` →
"Multiusuario, roles y permisos".

## Personalizar la marca

Todo lo que cambia por cliente está en **`src/config.ts`**. Guarda el archivo y la app se actualiza sola.

| Qué quieres cambiar | Dónde, dentro de `src/config.ts` |
| --- | --- |
| Nombre del negocio | `NOMBRE_NEGOCIO` (arriba del archivo) |
| Eslogan | `negocio.eslogan` |
| Logo | Pon tu imagen en `public/` y escribe su nombre en `negocio.logo` |
| Colores | `colores` (botones, fondo, menú…) |
| Moneda | `region.moneda` (`USD`, `MXN`, `COP`, `PEN`, `EUR`…) |
| Formato de números y fechas | `region.idioma` (`es-419`, `es-MX`, `es-CO`…) |
| Correo, teléfono, WhatsApp | `contacto` |
| Personalidad de la IA | `ia.instrucciones` |
| Textos de cada pantalla | `textos` |

El logo y los colores también se usan en los PDF y Excel que exporta la app.

**Regla de oro:** no escribas nombres, colores ni textos del negocio dentro de los componentes; agrégalos en `src/config.ts` y léelos desde ahí.

## Pruebas en el navegador (Playwright)

Abren la app en un navegador de verdad y la recorren como cada usuario de prueba (`e2e/`).
La primera vez instala el navegador de pruebas:

```bash
npx playwright install chromium
```

Después, con Supabase local encendido (y `npx supabase functions serve` en otra terminal para probar las invitaciones):

```bash
npm run test:e2e
```

- **Barrido de pantallas**: cada pantalla de cada rol, en celular y computador. Revisa que termine de cargar, que no se mueva de lado, que nada se salga de su tarjeta y que la consola quede sin errores. Guarda una captura de cada una en `e2e/capturas/`.
- **Roles**: el Dueño ve todo, exporta a Excel y PDF y edita el negocio; el Administrador gestiona el equipo pero no toca a los Dueños ni los datos del negocio; el Miembro solo consulta; "Otro negocio" no ve datos ajenos; una contraseña incorrecta muestra un aviso claro.
- **Equipo**: el Dueño invita a alguien que ya tiene cuenta, a esa persona le llega el aviso en la campana y en su Panel, y la rechaza.

Si algo falla, `npm run test:e2e:reporte` abre el informe con la captura y el paso a paso.

## Estructura de carpetas

```
src/
  config.ts          <- marca del negocio (edita este)
  App.tsx            <- mapa de pantallas
  components/        <- piezas reutilizables (menú, botones, campana, exportar…)
  pages/             <- pantallas: Login, Panel, Asistente, Equipo, Configuración, Bienvenida
  lib/               <- Supabase, login, negocio activo, equipo, notificaciones, exportar, IA
public/
  logo.svg           <- logo (reemplázalo)
marca/               <- archivos originales de la marca (no se publican)
supabase/
  migrations/        <- tablas, roles, permisos y reglas de seguridad
  seed.sql           <- datos y usuarios de ejemplo (solo local)
  templates/         <- correo de invitación
  functions/
    asistente-ia/    <- función del servidor que llama a la IA
    invitar-miembro/ <- función del servidor que envía las invitaciones
e2e/                 <- pruebas en el navegador con Playwright (npm run test:e2e)
```

### Agregar una pantalla nueva

1. Crea el archivo en `src/pages/`, por ejemplo `Clientes.tsx`.
2. Regístrala en `src/App.tsx` (dentro del bloque con `<Layout />`).
3. Agrégala al menú en `src/components/MenuLateral.tsx`.
4. Si guarda datos, crea su tabla con `negocio_id` y reglas RLS (ver `CLAUDE.md`).
5. Agrégala a `e2e/barrido.spec.ts` para que las pruebas la revisen en celular y computador.

## Publicar en internet (Vercel)

1. Entra a [vercel.com](https://vercel.com) → **Add New → Project** y elige tu repositorio.
2. En **Environment Variables** agrega `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY` (los mismos valores de tu `.env`).
3. Pulsa **Deploy**.
4. Copia la dirección que te da Vercel (ej: `https://mi-app.vercel.app`) y pégala en Supabase:
   **Authentication → URL Configuration → Site URL**, y agrega `https://mi-app.vercel.app/**` en **Redirect URLs**.

Las llaves de IA **no** van en Vercel: ya están guardadas en Supabase (Paso 2).

## Seguridad

- El archivo `.env` nunca se sube a GitHub (está en `.gitignore`).
- Las llaves de la IA solo existen en los *secrets* de Supabase; el navegador nunca las ve.
- Todas las tablas tienen **RLS** activado: cada negocio solo ve y edita sus datos, según el rol de cada persona.
- Los permisos se validan en la base de datos con funciones SQL; la pantalla solo oculta botones.
- Las funciones del servidor solo responden a usuarios con sesión iniciada.
- Cada usuario registrado puede usar el asistente (y gastar saldo de tu cuenta de IA). Si la app es solo para tu equipo, desactiva el registro público en **Authentication → Sign In / Providers → Allow new users to sign up** e invita a las personas desde la pantalla Equipo.

## Comandos

| Comando | Qué hace |
| --- | --- |
| `npm install` | Instala las dependencias (solo la primera vez) |
| `npm run dev` | Abre la app en modo desarrollo en <http://localhost:5173> |
| `npm run build` | Revisa errores y genera la versión final en `dist/` |
| `npm run preview` | Muestra la versión final para probarla |
| `npx supabase start` | Enciende Supabase en tu computador (necesita Docker) |
| `npx supabase db reset` | Vuelve a crear la base local con los datos de ejemplo |
| `npm run test:e2e` | Pruebas en el navegador con Playwright (todos los roles, celular y computador) |

## Problemas comunes

- **"Falta conectar Supabase"**: revisa que el archivo se llame exactamente `.env` (no `.env.txt`) y reinicia `npm run dev`.
- **"No se pudieron cargar tus negocios"**: faltan las migraciones del Paso 1 (punto 4).
- **"No se pudieron cargar los productos"**: faltan las migraciones del Paso 1 (punto 4).
- **"No se pudo conectar con la función de invitaciones"** o **"…de IA"**: falta publicar las funciones (Paso 2).
- **"No se pudo enviar el correo de invitación"**: configura el SMTP (Paso 3) o revisa el límite de correos por hora.
- **El enlace de la invitación lleva a otra página**: agrega `TU-DIRECCIÓN/**` en **Redirect URLs** de Supabase.
- **"Falta configurar la llave de la IA"**: falta `npx supabase secrets set ANTHROPIC_API_KEY=...`.
- **"La llave de la IA no es válida"**: revisa la llave y vuelve a guardarla con `secrets set`.
- **El correo de confirmación lleva a una página que no abre**: revisa la **Site URL** en Supabase.

## Licencia

Uso sujeto a la licencia incluida en el archivo `LICENSE`.
