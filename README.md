![image alt](https://github.com/Viviendo-de-IA/trattovia/blob/118b7583e5143a900414d6132c4a08a2684f23b5/Logo%20tratto.png)

# Trattovia · CRM omnicanal · Viviendo de IA

Un CRM con una **bandeja única** donde llegan los mensajes de **WhatsApp, Instagram y Facebook** de tu negocio. Cada conversación se convierte en un contacto, se asigna a un agente y puede pasar a una oportunidad de venta. La conexión con los canales se hace a través de [Zernio](https://zernio.com).

**Incluye:**

- **Bandeja unificada** de WhatsApp, Instagram y Facebook Messenger, en tiempo real (sin recargar).
- **Responder desde el CRM**, con el estado de cada mensaje: enviando, enviado, entregado, leído o falló.
- **Asignar** conversaciones a agentes, **cerrarlas** y reabrirlas. Si el cliente vuelve a escribir, se reabre sola.
- **Contactos** creados automáticamente desde cada conversación, con su historial.
- **Oportunidades** en un embudo de 5 etapas, con próxima acción obligatoria.
- **Respuestas rápidas** guardadas, con las variables `{nombre}` y `{agente}`.
- **IA con revisión humana**: respuesta sugerida y resumen de la conversación. La sugerencia queda en la caja de texto; nunca se envía sola.
- **3 reportes** con exportación a Excel.
- **2 roles**: Dueño y Agente. El Agente solo ve sus conversaciones y las que están sin asignar.
- **Guía "Primeros pasos"** que se marca sola, campana de avisos, sonido opcional y contador en la pestaña.
- **Modo demo**: simula mensajes de clientes sin cuenta de Zernio.
- **Marca en un solo archivo**: nombre, logo, colores, textos, moneda e idioma en `src/config.ts`.

**Versión 2:** plantillas de WhatsApp (para escribir pasadas las 24 horas), envío de archivos, etiquetas, campañas, horario de atención, traspaso de la IA a una persona, reparto automático de conversaciones, recordatorios de seguimiento y unir contactos. Están explicadas en [Versión 2](#versión-2).

**No incluye:** comentarios de publicaciones, otros canales (SMS, correo), llamadas, crear plantillas de WhatsApp desde la app (se crean en el panel de Zernio) y plantillas con imagen o botones con datos.

Hecha con React + Vite + TypeScript + Tailwind CSS + Supabase.

---

## Requisitos

- [Node.js](https://nodejs.org) 22 o superior (descarga la versión "LTS").
- Una cuenta gratis en [Supabase](https://supabase.com).
- Una cuenta de **[Zernio](https://zernio.com)** con su llave de API y el **Inbox (mensajes)** activo en tu plan. El costo de Zernio es aparte.
- Tus canales: cuenta de **WhatsApp Business**, **página de Facebook** e **Instagram profesional**.
- Una llave de IA: [Anthropic](https://console.anthropic.com) u [OpenAI](https://platform.openai.com/api-keys).
- [Vercel](https://vercel.com) para publicarla (gratis).
- Opcional, para probar todo en tu computador: [Docker Desktop](https://www.docker.com/products/docker-desktop/).

> ¿Solo quieres verla funcionar? Sigue "Probar en tu computador": trae datos de ejemplo y el **modo demo**, sin Zernio.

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

En otra terminal enciende las funciones del servidor (las usa el chat para enviar):

```bash
npx supabase functions serve
```

Luego `npm run dev` y entra con un usuario de prueba (todos con la contraseña `Demo-1234`):

| Correo | Rol en "Negocio de ejemplo" |
| --- | --- |
| `dueno@ejemplo.test` | Dueño: ve todo |
| `agente1@ejemplo.test` | Agente: ve sus conversaciones y las sin asignar |
| `agente2@ejemplo.test` | Agente |
| `otro@ejemplo.test` | Dueño de "Otro negocio" (para ver que cada negocio solo ve lo suyo) |

El negocio de ejemplo trae 3 canales de demostración, 20 contactos, 25 conversaciones con 200 mensajes, 10 oportunidades y 6 respuestas rápidas.

- **Supabase Studio** (ver y editar las tablas): <http://127.0.0.1:54323>
- **Correos de prueba** (invitaciones, recuperar contraseña): <http://127.0.0.1:54324>
- Volver a los datos de ejemplo: `npx supabase db reset`. Apagar: `npx supabase stop`.

> Estos usuarios de prueba existen **solo en tu computador**. `supabase/seed.sql` nunca se ejecuta en la nube.

### Modo demo (sin Zernio)

Sirve para probar el CRM y para mostrarlo a un cliente:

1. Entra como Dueño y abre **Canales**.
2. Pulsa **"Simular mensaje entrante"**: llega un mensaje de un cliente inventado y aparece en la bandeja en segundos.
3. Respóndelo: el mensaje pasa solo a enviado, entregado y leído, y el "cliente" contesta.

En un negocio nuevo, el botón **"Activar modo demo"** crea los 3 canales de demostración. **"Borrar datos de demostración"** los quita con sus conversaciones cuando ya conectes tus canales reales.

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
   **No** ejecutes `supabase/seed.sql` en la nube: es solo para pruebas locales.
5. En **Authentication → URL Configuration**:
   - **Site URL**: `http://localhost:5173`
   - **Redirect URLs**: agrega `http://localhost:5173/**` (lo necesitan las invitaciones).
6. Detén la app (Ctrl + C) y vuelve a ejecutar `npm run dev`.

Listo: crea tu cuenta en la pantalla de registro. Al registrarte se crea tu negocio y quedas como Dueño.

> **Confirmación por correo:** por defecto Supabase envía un correo para confirmar cada cuenta nueva.
> Mantenla activada en producción: aceptar invitaciones exige un correo confirmado.

## Paso 2 · Crear tu cuenta de Zernio y tu llave

1. Crea tu cuenta en [zernio.com](https://zernio.com) y elige un plan que incluya el **Inbox** (mensajes directos).
2. Entra a <https://zernio.com/dashboard/api-keys> y crea una **llave de API** (empieza con `sk_`). Cópiala: se muestra una sola vez.
3. Inventa dos secretos largos y al azar (por ejemplo con `openssl rand -hex 32`):
   - el **secreto del webhook**: con él Zernio firma cada mensaje que te envía;
   - el **secreto del respaldo**: protege la revisión de cada 15 minutos.

## Paso 3 · Guardar los secretos y publicar las funciones

Las llaves de Zernio y de la IA viven **solo en Supabase**, nunca en el navegador:

```bash
npx supabase secrets set ZERNIO_API_KEY=sk_tu_llave ZERNIO_WEBHOOK_SECRET=tu_secreto_del_webhook CRON_SECRET=tu_secreto_del_respaldo
npx supabase secrets set ANTHROPIC_API_KEY=tu-llave-de-anthropic
npx supabase functions deploy
```

- Cuando la terminal pregunte si quieres aplicar el cambio en tu proyecto, escribe `y` y Enter.
- **La app también lo explica:** en **Asistente IA** y en **Configuración** hay un paso a paso para conectar la IA (dónde crear la llave de Anthropic u OpenAI, los comandos para copiar, si la llave ya está guardada y un botón **Probar la IA**). La llave nunca se escribe en la app ni llega al navegador.
- ¿Prefieres OpenAI? Usa `npx supabase secrets set OPENAI_API_KEY=tu-llave-de-openai`. Con una llave basta.
- Si cargas las dos, se usa Anthropic. Para elegir OpenAI: `npx supabase secrets set IA_PROVEEDOR=openai`.
- **Fotos y audios:** la IA mira las fotos que envía el cliente (con cualquiera de las dos llaves) y entiende sus audios. Los audios los convierte a texto OpenAI, así que **para los audios hace falta `OPENAI_API_KEY` aunque uses Anthropic**. La transcripción queda guardada y se ve en el chat. Sin esa llave, la IA le pide al cliente que escriba o pasa el chat a una persona.

Abre la pantalla **Canales**: en "Conexión con Zernio" debe decir **"Funciona"**. (Así se marca la misión 2 de la guía.)

## Paso 4 · Registrar el webhook en Zernio

El webhook es el aviso que Zernio le envía a tu CRM cada vez que llega un mensaje.

1. En tu CRM abre **Canales** y copia la dirección del **Webhook**. Tiene esta forma:
   `https://TU-PROYECTO.supabase.co/functions/v1/zernio-webhook`
2. Entra a <https://zernio.com/dashboard/webhooks> y crea un webhook con:
   - **URL**: la dirección que copiaste.
   - **Secret**: el mismo valor que guardaste en `ZERNIO_WEBHOOK_SECRET`.
   - **Eventos**: `message.received`, `message.sent`, `message.delivered`, `message.read`, `message.failed`,
     `conversation.started`, `reaction.received`, `account.connected` y `account.disconnected`.
3. Guarda. Cuando llegue el primer mensaje de un cliente (Paso 5), en **Canales → Webhook** verás la fecha del **último evento recibido**.

Cada evento se verifica con su firma: si alguien envía un aviso falso, el CRM responde 401 y no guarda nada.

## Paso 5 · Conectar tus canales

En **Canales** pulsa **Conectar WhatsApp**, **Conectar Instagram**, **Conectar Facebook**, **Conectar X** o **Conectar TikTok**. Se abre la página oficial de Zernio; sigue los pasos y al terminar vuelves al CRM con la cuenta en la lista.

- **Telegram** funciona con un bot: al pulsar **Conectar Telegram** el CRM muestra un código. Envíaselo al bot de Zernio desde el chat o canal que quieres atender y pulsa **"Ya envié el código"**.
- **Bluesky** se conecta desde el panel de Zernio con una "contraseña de aplicación" de Bluesky (así esa contraseña nunca pasa por el CRM). Después pulsa **Actualizar** en Canales.
- Conectar **X** exige tener un método de pago en Zernio.

- También puedes conectarlas desde el panel de Zernio. En ese caso usa el perfil que el CRM creó para tu negocio (lleva el nombre de tu negocio) y luego pulsa **Actualizar** en Canales.
- Escríbete desde tu celular a ese canal: el mensaje aparece en la **Bandeja** en segundos. Respóndelo desde el CRM.

## Paso 6 · Respaldo cada 15 minutos

Si el webhook se cae un rato, el CRM revisa Zernio cada 15 minutos y recupera los mensajes que falten (sin duplicar). Para activarlo, en Supabase abre **SQL Editor** y ejecuta una sola vez, con tus datos:

```sql
select vault.create_secret('https://TU-PROYECTO.supabase.co/functions/v1/zernio-respaldo', 'respaldo_url');
select vault.create_secret('tu_secreto_del_respaldo', 'respaldo_secreto');
```

El segundo valor debe ser **igual** al `CRON_SECRET` del Paso 3. En **Canales** verás la fecha de la última revisión.
El respaldo también avisa al Dueño si una cuenta se desconecta o si Zernio no puede consultarla.

## Paso 7 · Invitaciones por correo (SMTP)

El correo que trae Supabase **solo llega a los miembros de tu equipo de Supabase** y tiene un límite muy bajo por hora.
Para invitar a tus agentes:

1. Crea una cuenta en un servicio de correo (por ejemplo [Resend](https://resend.com)) y verifica tu dominio.
2. En Supabase ve a **Authentication → Emails → SMTP Settings** y pega los datos del servicio.
3. En **Authentication → Emails → Invite user** pega el contenido de `supabase/templates/invitacion.html`
   (el correo de invitación en español).

En local no hace falta: los correos se ven en <http://127.0.0.1:54324>.

---

## Cómo funciona

### Roles

| Acción | Dueño | Agente |
| --- | --- | --- |
| Ver conversaciones | Todas | Las asignadas a él y las sin asignar |
| Responder | Todas | Las suyas (al responder una sin asignar, se le asigna) |
| Asignar o reasignar | Sí | Solo tomar una sin asignar |
| Cerrar y reabrir | Todas | Las suyas |
| Contactos | Todos | Los de sus conversaciones |
| Oportunidades | Todas | Las suyas |
| Respuestas rápidas | Crear, editar y borrar | Usar |
| Etiquetas | Crear y borrar | Poner y quitar en sus conversaciones |
| Campañas, horario, reparto y recordatorios | Sí | No |
| Unir contactos | Sí | No |
| Canales, equipo y exportar a Excel | Sí | No |
| Reportes | De todo el equipo | Solo los suyos |

Los permisos se aplican en la pantalla **y** en la base de datos (RLS): un agente no puede leer una conversación ajena ni con el enlace directo.

- Para **desactivar a un agente**, primero reasigna sus conversaciones abiertas (la app te lo pide).
- **¿Quieres otro nombre para un rol?** (ej. "Asesor" en vez de "Agente"). Cámbialo en `roles` dentro de `src/config.ts`.

### Reglas de cada canal

- **WhatsApp:** solo se puede escribir texto libre dentro de las **24 horas** siguientes al último mensaje del cliente. Pasado ese tiempo la caja de texto se desactiva y aparece el botón **Enviar plantilla**, que es lo único que WhatsApp permite.
- **Instagram y Facebook:** se puede responder hasta **7 días** después del último mensaje del cliente. Pasadas las primeras 24 horas el CRM envía la respuesta como mensaje de un agente humano, como indica la documentación de Zernio.
- **Telegram, X y Bluesky:** no tienen ventana de tiempo; se puede responder cuando sea. Los mensajes de X y Bluesky pueden tardar unos minutos en llegar, porque Zernio los consulta cada cierto tiempo.
- **TikTok:** solo se puede responder (el negocio no inicia la conversación), dentro de las **48 horas** siguientes al último mensaje del cliente y hasta **10 respuestas** por cada mensaje suyo. Requiere una cuenta Business con la mensajería aprobada por TikTok.
- Si la plataforma rechaza un mensaje, el agente ve el motivo y puede reintentar.

### Nunca se envía dos veces

- Cada envío lleva una clave única (`Idempotency-Key`): un doble clic o una mala conexión no duplican el mensaje.
- Si Zernio responde con un error del servidor, el CRM **no reintenta a ciegas**: primero consulta si el mensaje ya salió. Si no salió, queda como "Falló" con el botón **Reintentar**.
- Si Zernio está saturado (límite de solicitudes por minuto), el CRM espera lo que Zernio indique y reintenta solo.

### IA que responde sola a los clientes

- Se enciende en la pantalla **Asistente IA** (solo el Dueño). Ahí mismo escribes lo que la IA debe saber: qué vendes, precios, horarios, formas de pago y el tono. Sin instrucciones no se puede encender.
- Con la IA encendida, cada mensaje nuevo de un cliente recibe una respuesta automática por el mismo canal. En el chat esos mensajes llevan la etiqueta **IA**.
- La IA no inventa: si un dato no está en tus instrucciones, le dice al cliente que una persona se lo confirmará.
- **Detener IA** (botón del chat): la IA deja de responder esa conversación y queda a cargo de quien lo pulsó. Con **Reactivar IA** vuelve a responder.
- No responde reacciones, conversaciones cerradas ni mensajes antiguos que recupera el respaldo (más de 15 minutos).
- Si la IA falla (por ejemplo, la llave no es válida o no hay saldo), no se envía nada y el motivo aparece en la pantalla Asistente IA.
- Para probarla sin un canal real: activa el modo demo en Canales y usa **Simular mensaje entrante**.
- Cada respuesta consume saldo de tu cuenta de IA.

### IA para tu equipo

- **Sugerir con IA** lee los últimos 20 mensajes y los datos del contacto y propone una respuesta corta en el idioma del cliente. Aparece en la caja de texto para editarla. **Nunca se envía sola.**
- **Resumir** muestra en 3 líneas qué quiere el cliente, qué se le ofreció y qué falta.
- Si la IA falla, aparece un aviso y se sigue escribiendo a mano.
- Cada uso consume saldo de tu cuenta de IA.

### Versión 2

- **Plantillas de WhatsApp.** Se crean y se envían a revisión de Meta en tu panel de Zernio. En la pantalla **Campañas** pulsa **Traer plantillas** para verlas en la app. En el chat, el botón **Enviar plantilla** deja elegir una aprobada, completar sus datos y ver cómo le llegará al cliente. La app envía plantillas de texto con datos numerados (`{{1}}`, `{{2}}`); las que llevan imagen, botones con datos o datos con nombre aparecen como no compatibles.
- **Archivos.** El botón **Adjuntar archivo** envía fotos, videos, audios y documentos de hasta 16 MB. Se guardan en el depósito privado `adjuntos` de Supabase Storage y la plataforma los descarga con un enlace temporal. Cada red tiene sus límites: Bluesky no acepta archivos y TikTok solo una imagen sin texto.
- **Etiquetas.** El Dueño las crea en **Atención**. Cualquiera las pone o quita en el panel de detalles del chat y la bandeja se filtra por etiqueta.
- **Campañas.** Envían una plantilla aprobada a los contactos que escribieron por ese número de WhatsApp (todos, o solo los de una etiqueta; hasta 1000 por campaña). Los datos de la plantilla son iguales para todos. Una campaña se envía **una sola vez**; **Actualizar** trae de Zernio cuántos se entregaron y leyeron. Meta cobra cada plantilla y los números nuevos tienen un límite diario de personas.
- **Horario de atención y traspaso.** En **Atención** defines días, horas y zona horaria. En **Asistente IA** puedes elegir que la IA responda **solo fuera del horario**, y que **pase el chat a una persona** cuando el cliente lo pide, tiene un reclamo o la IA no sabe la respuesta: la IA se detiene en ese chat, el equipo recibe un aviso y la conversación aparece con la marca "Pide una persona".
- **Reparto automático.** Con el reparto encendido, cada conversación nueva se asigna por turnos a un agente activo (no al Dueño).
- **Recordatorios.** Cada hora la base de datos revisa las oportunidades cuya próxima acción vence hoy o ya venció, y las conversaciones donde el cliente lleva sin respuesta más horas de las que elegiste. Los avisos llegan a la campana.
- **Unir contactos.** En la ficha de un contacto, **Unir con otro contacto** pasa los canales, conversaciones y oportunidades del duplicado al contacto que estás viendo. No se puede deshacer.

Con el **modo demo** se puede probar todo sin Zernio: el WhatsApp de demostración trae dos plantillas de ejemplo y las campañas se marcan como enviadas sin salir a ningún teléfono.

### Conexiones con otras apps

La pantalla **Conexiones** (solo el Dueño) permite que Tratto se hable con tus otras apps de Viviendo de IA y con herramientas como n8n, Make o Zapier. Es un módulo común: todas las apps lo traen igual.

- **Llaves de API.** Crea una llave por cada app que vaya a usar los datos de este negocio, con permiso para leer, escribir o las dos. La llave se muestra una sola vez; en la base de datos queda solo su huella. Se revoca con un clic.
- **API.** La dirección es `https://TU-PROYECTO.supabase.co/functions/v1/api` y se usa con la cabecera `Authorization: Bearer via_...`:

  | Ruta | Qué hace |
  | --- | --- |
  | `GET /contactos` | Busca contactos (`?telefono=`, `?email=`, `?buscar=`) |
  | `POST /contactos` | Crea o encuentra un contacto por teléfono o correo |
  | `POST /eventos` | Recibe un aviso de otra app (formato común) |
  | `GET /actividad` | Avisos recibidos de otras apps (`?contacto_id=`) |
  | `POST /mensajes` | Envía un mensaje a un contacto por su conversación abierta (`{ telefono, texto }`). Respeta la ventana de cada red; con la cabecera `Idempotency-Key` no se envía dos veces |

- **Avisos a otras apps (webhooks).** Tratto avisa a la dirección que indiques cuando pasa algo: contacto nuevo o actualizado, conversación nueva, mensaje de un cliente, oportunidad nueva, venta ganada o perdida. Cada aviso va firmado (cabecera `X-VIA-Firma`, HMAC-SHA256 del cuerpo con el secreto del aviso) y se reintenta hasta 5 veces si la otra app no responde.
- **Mismo cliente en todas las apps.** Los avisos traen el contacto con nombre, teléfono y correo. La app que recibe lo reconoce por teléfono o correo; si no existe, lo crea. Lo que otra app avisa de un cliente aparece en su ficha y en el panel del chat ("En otras apps").
- **Para conectar dos apps:** en la que recibe, crea una llave con permiso para escribir; en la que avisa, crea un aviso con la dirección de la otra terminada en `/eventos` y esa llave. "Enviar prueba" confirma que llega.

Formato de un aviso:

```json
{ "id": "…", "tipo": "oportunidad.ganada", "app": "tratto", "negocio_id": "…", "creado_en": "…",
  "datos": { "contacto": { "nombre": "Ana", "telefono": "+593991234567", "email": null }, "titulo": "Venta ganada: Torta", "monto": 40 } }
```

### Reportes

Con filtro por mes y exportación a Excel (solo el Dueño):

1. **Conversaciones:** nuevas y cerradas por canal y por día.
2. **Por agente:** conversaciones atendidas, tiempo promedio de primera respuesta y mensajes enviados.
3. **Oportunidades:** cantidad y monto por etapa (de las creadas en el mes), y las ganadas y perdidas del mes con su motivo.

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
| Nombres de los roles | `roles` |
| Nombres de las etapas del embudo | `textos.etapas` |
| Textos de cada pantalla y misiones de la guía | `textos` |

El logo y los colores también se usan en los Excel que exporta la app.

## Publicar en internet (Vercel)

1. Entra a [vercel.com](https://vercel.com) → **Add New → Project** y elige tu repositorio.
2. En **Environment Variables** agrega `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY` (los mismos valores de tu `.env`).
3. Pulsa **Deploy**.
4. Copia la dirección que te da Vercel (ej: `https://mi-crm.vercel.app`) y pégala en Supabase:
   **Authentication → URL Configuration → Site URL**, y agrega `https://mi-crm.vercel.app/**` en **Redirect URLs**.

Las llaves de Zernio y de la IA **no** van en Vercel: ya están guardadas en Supabase (Paso 3).

## Pruebas

### Pruebas automáticas (servidor y base de datos)

Prueban, contra Supabase local y un "Zernio falso" que levantan las propias pruebas:

- **Webhook:** firma válida e inválida, evento repetido, mensaje que llega antes que su conversación y cada evento de estado.
- **Envío:** idempotencia, error 500 sin duplicar, límite 429 con espera, rechazo de la plataforma y ventana de 24 horas.
- **Respaldo:** recupera los mensajes perdidos sin duplicar y avisa si una cuenta falla.
- **Permisos:** un agente no lee conversaciones ajenas (consultas directas a Supabase).
- **Reportes, guía de inicio, modo demo** y que las llaves no estén en ningún archivo del navegador.

```bash
npx supabase start
npx supabase db reset
npx supabase functions serve --env-file pruebas/funciones.env   # en otra terminal
npm test
```

### Pruebas en el navegador (Playwright)

Abren la app en un navegador de verdad y la recorren como Dueño y como Agente, en celular (375 px) y en computador. La primera vez instala el navegador de pruebas:

```bash
npx playwright install chromium
```

Con Supabase local y las funciones encendidas (igual que arriba):

```bash
npm run test:e2e
```

Guardan una captura de cada pantalla en `e2e/capturas/`. Si algo falla, `npm run test:e2e:reporte` abre el informe con la captura y el paso a paso.

> La **prueba real** con WhatsApp, Instagram y Facebook necesita tu cuenta de Zernio: haz los pasos 2 a 5 y escríbete desde tu celular a cada canal.

## Estructura de carpetas

```
src/
  config.ts            <- marca y textos del negocio (edita este)
  App.tsx              <- mapa de pantallas
  components/          <- piezas reutilizables (menú, botones, ventanas, tablas…)
    bandeja/           <- lista de conversaciones, chat, burbuja y panel del contacto
  pages/               <- Bandeja, Contactos, Oportunidades, Respuestas rápidas, Canales,
                          Reportes, Primeros pasos, Asistente, Equipo, Configuración
  lib/
    crm.ts             <- todos los datos del CRM (conversaciones, mensajes, reportes…)
    bandeja.tsx        <- conversaciones en vivo, contador de la pestaña y sonido
public/
  logo.svg             <- logo (reemplázalo)
  demo/                <- archivos de ejemplo del modo demo
supabase/
  migrations/          <- tablas, roles, permisos, reglas de seguridad y funciones SQL
  seed.sql             <- datos y usuarios de ejemplo (solo local)
  functions/
    zernio-webhook/    <- recibe los mensajes de Zernio (verifica la firma)
    zernio-enviar/     <- envía los mensajes y marca como leído
    zernio-respaldo/   <- revisión de cada 15 minutos
    zernio-canales/    <- cuentas conectadas y estado de Zernio
    zernio-adjunto/    <- entrega al chat las fotos, audios y documentos entrantes
    zernio-campanas/   <- trae las plantillas de WhatsApp y envía las campañas
    api/               <- API para otras apps (se entra con una llave de la pantalla Conexiones)
    ia-conversacion/   <- "Sugerir con IA" y "Resumir"
    ia-responder/      <- la IA responde en los canales de demostración
    invitar-miembro/   <- invitaciones del equipo
    _compartido/       <- conexión con Zernio que usan las demás
pruebas/               <- pruebas automáticas (npm test)
e2e/                   <- pruebas en el navegador (npm run test:e2e)
```

## Seguridad

- El archivo `.env` nunca se sube a GitHub (está en `.gitignore`).
- Las llaves de Zernio y de la IA solo existen en los *secrets* de Supabase; el navegador nunca las ve.
- El webhook verifica la firma de cada evento (HMAC-SHA256) antes de guardar nada.
- Todas las tablas tienen **RLS** activado: cada negocio solo ve sus datos y cada agente solo sus conversaciones.
- Las conversaciones y los mensajes no se pueden escribir directo desde el navegador: solo con las funciones que validan cada regla.
- Cada usuario registrado puede usar la IA (y gastar saldo de tu cuenta). Si la app es solo para tu equipo, desactiva el registro público en **Authentication → Sign In / Providers → Allow new users to sign up** e invita a las personas desde la pantalla Equipo.

## Comandos

| Comando | Qué hace |
| --- | --- |
| `npm install` | Instala las dependencias (solo la primera vez) |
| `npm run dev` | Abre la app en modo desarrollo en <http://localhost:5173> |
| `npm run build` | Revisa errores y genera la versión final en `dist/` |
| `npm run preview` | Muestra la versión final para probarla |
| `npx supabase start` | Enciende Supabase en tu computador (necesita Docker) |
| `npx supabase db reset` | Vuelve a crear la base local con los datos de ejemplo |
| `npx supabase functions serve` | Enciende las funciones del servidor en local |
| `npm test` | Pruebas automáticas del servidor y la base de datos |
| `npm run test:e2e` | Pruebas en el navegador (Dueño y Agente, celular y computador) |

## Problemas comunes

- **"Falta conectar Supabase"**: revisa que el archivo se llame exactamente `.env` (no `.env.txt`) y reinicia `npm run dev`.
- **"No se pudieron cargar tus negocios"** o **"…las conversaciones"**: faltan las migraciones del Paso 1 (punto 4).
- **"No se pudo conectar con el servidor"** al enviar: falta publicar las funciones (Paso 3) o, en local, falta `npx supabase functions serve`.
- **Canales dice "Falta configurar la llave de Zernio"**: falta `npx supabase secrets set ZERNIO_API_KEY=...` (Paso 3). El resto del CRM sigue funcionando.
- **Canales dice "No responde" o "La llave de Zernio no es válida"**: revisa la llave en <https://zernio.com/dashboard/api-keys> y vuelve a guardarla.
- **No llegan los mensajes**: revisa en **Canales → Webhook** la fecha del último evento. Si dice "Todavía no", revisa la URL y los eventos del webhook en Zernio (Paso 4). Si Zernio muestra errores 401, el **Secret** del webhook no coincide con `ZERNIO_WEBHOOK_SECRET`.
- **Un canal aparece "Desconectada"**: vuelve a conectarlo con el botón **Conectar** de ese canal.
- **"Pasaron más de 24 horas…"** en WhatsApp: es una regla de WhatsApp. Podrás responder cuando el cliente vuelva a escribir.
- **Un mensaje quedó en "Falló"**: lee el motivo debajo del mensaje y pulsa **Reintentar**. El CRM comprueba primero que no haya salido.
- **"Zernio está recibiendo demasiadas solicitudes"**: tu plan de Zernio limita las solicitudes por minuto (60 con hasta 2 cuentas conectadas; 600 desde 3 cuentas). Espera un momento.
- **"Tu plan de Zernio no permite esta acción"** o un error 403 al enviar: tu plan no incluye el Inbox. Actívalo en Zernio.
- **El respaldo dice "Sin configurar"**: falta `CRON_SECRET` (Paso 3). Si dice "Última vez: Todavía no" después de 15 minutos, faltan los dos datos del Paso 6.
- **"Falta configurar la llave de la IA"**: falta `npx supabase secrets set ANTHROPIC_API_KEY=...` (Paso 3).
- **"No se pudo enviar el correo de invitación"**: configura el SMTP (Paso 7) o revisa el límite de correos por hora.
- **No puedo desactivar a un agente**: tiene conversaciones abiertas. Reasígnalas en la bandeja (Detalles → Agente asignado).
- **El enlace de la invitación lleva a otra página**: agrega `TU-DIRECCIÓN/**` en **Redirect URLs** de Supabase.

## Licencia

Uso sujeto a la licencia incluida en el archivo `LICENSE`.
