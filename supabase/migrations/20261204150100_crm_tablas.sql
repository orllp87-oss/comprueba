-- ============================================================
--  Trattovia (CRM omnicanal) · Tablas y reglas de seguridad (RLS)
-- ============================================================
--  Tablas:
--    • integracion_zernio    -> datos de la conexión de cada negocio con Zernio
--    • canales               -> cuentas conectadas (WhatsApp, Instagram, Facebook)
--    • contactos             -> personas que escriben al negocio
--    • contacto_identidades  -> cómo se identifica cada contacto en cada canal
--    • conversaciones        -> un chat con un contacto en un canal
--    • mensajes              -> cada mensaje entrante o saliente
--    • oportunidades         -> embudo de ventas (5 etapas)
--    • respuestas_rapidas    -> textos guardados para responder más rápido
--    • eventos_zernio        -> avisos (webhooks) recibidos de Zernio, para no repetirlos
--
--  Seguridad (se aplica aquí, no solo en la pantalla):
--    • Toda tabla lleva negocio_id y RLS activado.
--    • El Dueño (permiso conversaciones.todas) ve todo lo de su negocio.
--    • El Agente (permiso conversaciones.ver) ve SOLO las conversaciones asignadas
--      a él y las que están sin asignar, con sus mensajes y contactos, y SUS oportunidades.
--    • Las conversaciones y los mensajes no se escriben directo desde la app:
--      se usan las funciones de la siguiente migración (tomar, asignar, cerrar,
--      preparar_envio...), que validan cada regla.
-- ============================================================


-- ============================================================
--  1) CONEXIÓN CON ZERNIO (una fila por negocio)
-- ============================================================
create table public.integracion_zernio (
  negocio_id               uuid primary key references public.negocios (id) on delete cascade,
  -- Perfil de Zernio de este negocio (se crea con externalId = negocio_id)
  zernio_profile_id        text,
  -- Última vez que la llave de la API respondió bien (misión de la guía de inicio)
  llave_verificada_en      timestamptz,
  -- Hasta dónde llegó el respaldo de cada 15 minutos (valor sync.nextUpdatedSince de Zernio)
  sincronizado_hasta       text,
  ultima_sincronizacion_en timestamptz,
  ultimo_error             text check (char_length(ultimo_error) <= 500)
);

comment on table public.integracion_zernio is
  'Datos de la conexión de cada negocio con Zernio. Solo la usan las funciones del servidor.';

alter table public.integracion_zernio enable row level security;
-- Sin reglas: desde el navegador no se lee ni se escribe (se consulta con estado_integracion()).
revoke all on public.integracion_zernio from anon, authenticated;


-- ============================================================
--  2) CANALES (cuentas conectadas en Zernio)
-- ============================================================
create table public.canales (
  id                bigint generated always as identity primary key,
  negocio_id        uuid not null references public.negocios (id) on delete cascade,
  -- Id de la cuenta en Zernio (los canales de demostración empiezan con "demo-")
  zernio_account_id text not null unique check (char_length(zernio_account_id) between 1 and 200),
  plataforma        text not null check (plataforma in ('whatsapp', 'instagram', 'facebook')),
  nombre            text not null check (char_length(nombre) between 1 and 200),
  estado            text not null default 'conectado' check (estado in ('conectado', 'desconectado')),
  -- Canal de demostración: simula mensajes sin usar Zernio
  es_demo           boolean not null default false,
  actualizado_en    timestamptz not null default now()
);

comment on table public.canales is 'Cuentas de WhatsApp, Instagram y Facebook conectadas en Zernio.';

create index canales_negocio_idx on public.canales (negocio_id);

alter table public.canales enable row level security;

create policy "Ver los canales de mi negocio" on public.canales for select to authenticated
  using (negocio_id in (select privado.negocios_con_permiso('canales.ver')));

revoke all on public.canales from anon, authenticated;
grant select on public.canales to authenticated;


-- ============================================================
--  3) CONTACTOS Y SUS IDENTIDADES
-- ============================================================
create table public.contactos (
  id         bigint generated always as identity primary key,
  negocio_id uuid not null references public.negocios (id) on delete cascade,
  nombre     text not null check (char_length(trim(nombre)) between 1 and 200),
  telefono   text check (char_length(telefono) <= 40),
  email      text check (char_length(email) <= 254),
  notas      text check (char_length(notas) <= 4000),
  creado_en  timestamptz not null default now()
);

comment on table public.contactos is 'Personas que escriben al negocio. Se crean solas con la primera conversación.';

create index contactos_negocio_idx on public.contactos (negocio_id, nombre);

create table public.contacto_identidades (
  id               bigint generated always as identity primary key,
  negocio_id       uuid not null references public.negocios (id) on delete cascade,
  contacto_id      bigint not null references public.contactos (id) on delete cascade,
  plataforma       text not null check (plataforma in ('whatsapp', 'instagram', 'facebook')),
  -- Identificador que envía la plataforma: teléfono en WhatsApp, id de usuario en Instagram y Facebook
  id_en_plataforma text not null check (char_length(id_en_plataforma) between 1 and 200),
  -- Nombre de usuario visible (ej. @maria), cuando la plataforma lo envía
  usuario          text check (char_length(usuario) <= 200),
  -- El mismo cliente por el mismo canal siempre es el mismo contacto
  unique (negocio_id, plataforma, id_en_plataforma)
);

comment on table public.contacto_identidades is 'Cómo se identifica cada contacto en cada plataforma (evita contactos repetidos).';

create index contacto_identidades_contacto_idx on public.contacto_identidades (contacto_id);


-- ============================================================
--  4) CONVERSACIONES
-- ============================================================
create table public.conversaciones (
  id                     bigint generated always as identity primary key,
  negocio_id             uuid not null references public.negocios (id) on delete cascade,
  canal_id               bigint not null references public.canales (id) on delete cascade,
  -- Copia de la plataforma del canal: el Agente la necesita para el ícono y no ve la tabla canales
  plataforma             text not null check (plataforma in ('whatsapp', 'instagram', 'facebook')),
  -- Id de la conversación en la plataforma (el `id` que devuelve GET /v1/inbox/conversations
  -- y el `conversation.platformConversationId` de los webhooks)
  zernio_conversation_id text not null check (char_length(zernio_conversation_id) between 1 and 300),
  contacto_id            bigint not null references public.contactos (id) on delete cascade,
  -- Agente asignado (vacío = sin asignar)
  agente_id              uuid references auth.users (id) on delete set null,
  estado                 text not null default 'abierta' check (estado in ('abierta', 'cerrada')),
  no_leidos              integer not null default 0 check (no_leidos >= 0),
  ultimo_mensaje_en      timestamptz,
  -- Último mensaje del CLIENTE: de aquí sale la ventana de 24 horas de WhatsApp
  ultimo_entrante_en     timestamptz,
  -- Texto corto del último mensaje, para la lista de la bandeja
  ultimo_texto           text check (char_length(ultimo_texto) <= 200),
  creado_en              timestamptz not null default now(),
  cerrada_en             timestamptz,
  unique (canal_id, zernio_conversation_id)
);

comment on table public.conversaciones is 'Un chat con un contacto en un canal. Se cambia solo con las funciones de la bandeja.';

create index conversaciones_bandeja_idx on public.conversaciones (negocio_id, estado, ultimo_mensaje_en desc);
create index conversaciones_agente_idx on public.conversaciones (agente_id) where agente_id is not null;
create index conversaciones_contacto_idx on public.conversaciones (contacto_id);

alter table public.conversaciones enable row level security;

-- Dueño: todas. Agente: las suyas y las que están sin asignar.
create policy "Ver mis conversaciones y las sin asignar" on public.conversaciones for select to authenticated
  using (
    negocio_id in (select privado.negocios_con_permiso('conversaciones.todas'))
    or (
      negocio_id in (select privado.negocios_con_permiso('conversaciones.ver'))
      and (agente_id is null or agente_id = (select auth.uid()))
    )
  );

revoke all on public.conversaciones from anon, authenticated;
grant select on public.conversaciones to authenticated;


-- Reglas de contactos (van aquí porque dependen de las conversaciones que ve cada quien)
alter table public.contactos enable row level security;

-- Dueño: todos. Agente: los contactos de las conversaciones que puede ver.
create policy "Ver los contactos de mis conversaciones" on public.contactos for select to authenticated
  using (
    negocio_id in (select privado.negocios_con_permiso('conversaciones.todas'))
    or (
      negocio_id in (select privado.negocios_con_permiso('conversaciones.ver'))
      and exists (select 1 from public.conversaciones c where c.contacto_id = contactos.id)
    )
  );

create policy "Editar los contactos de mis conversaciones" on public.contactos for update to authenticated
  using (
    negocio_id in (select privado.negocios_con_permiso('conversaciones.todas'))
    or (
      negocio_id in (select privado.negocios_con_permiso('conversaciones.ver'))
      and exists (select 1 from public.conversaciones c where c.contacto_id = contactos.id)
    )
  )
  with check (
    negocio_id in (select privado.negocios_con_permiso('conversaciones.ver'))
  );

revoke all on public.contactos from anon, authenticated;
grant select on public.contactos to authenticated;
-- Desde la app solo se editan estos datos (los contactos se crean solos al llegar un mensaje).
grant update (nombre, telefono, email, notas) on public.contactos to authenticated;

alter table public.contacto_identidades enable row level security;

create policy "Ver los canales de mis contactos" on public.contacto_identidades for select to authenticated
  using (
    negocio_id in (select privado.negocios_con_permiso('conversaciones.ver'))
    and exists (select 1 from public.contactos c where c.id = contacto_identidades.contacto_id)
  );

revoke all on public.contacto_identidades from anon, authenticated;
grant select on public.contacto_identidades to authenticated;


-- ============================================================
--  5) MENSAJES
-- ============================================================
create table public.mensajes (
  id                bigint generated always as identity primary key,
  negocio_id        uuid not null references public.negocios (id) on delete cascade,
  conversacion_id   bigint not null references public.conversaciones (id) on delete cascade,
  -- Id del mensaje en la plataforma (webhook: message.platformMessageId; API: id / data.messageId)
  zernio_message_id text check (char_length(zernio_message_id) <= 500),
  direccion         text not null check (direccion in ('entrante', 'saliente')),
  texto             text check (char_length(texto) <= 10000),
  -- Lista de adjuntos: [{ "tipo": "image", "url": "...", "mime": "image/jpeg" }]
  adjuntos          jsonb not null default '[]'::jsonb check (jsonb_typeof(adjuntos) = 'array'),
  -- Los mensajes entrantes se guardan como "entregado"
  estado            text not null default 'entregado'
                      check (estado in ('enviando', 'enviado', 'entregado', 'leido', 'fallo')),
  -- Quién lo envió desde el CRM (vacío en los entrantes y en los enviados fuera del CRM)
  autor_id          uuid references auth.users (id) on delete set null,
  -- Clave única de cada envío: evita que un mensaje salga dos veces
  idempotency_key   uuid unique,
  -- Cuántas veces se intentó enviar (cada reintento manual usa una clave nueva en Zernio)
  intentos          integer not null default 0,
  -- Motivo cuando el envío falla (se le muestra al agente)
  error             text check (char_length(error) <= 500),
  creado_en         timestamptz not null default now()
);

comment on table public.mensajes is 'Mensajes de cada conversación. Se crean con las funciones del servidor.';

create index mensajes_conversacion_idx on public.mensajes (conversacion_id, creado_en);
create index mensajes_negocio_fecha_idx on public.mensajes (negocio_id, creado_en);
create index mensajes_autor_idx on public.mensajes (autor_id) where autor_id is not null;
-- Un mismo mensaje de la plataforma nunca se guarda dos veces
create unique index mensajes_zernio_unico on public.mensajes (conversacion_id, zernio_message_id)
  where zernio_message_id is not null;

alter table public.mensajes enable row level security;

-- Se ven los mensajes de las conversaciones que la persona puede ver.
create policy "Ver los mensajes de mis conversaciones" on public.mensajes for select to authenticated
  using (
    negocio_id in (select privado.negocios_con_permiso('conversaciones.ver'))
    and exists (select 1 from public.conversaciones c where c.id = mensajes.conversacion_id)
  );

revoke all on public.mensajes from anon, authenticated;
grant select on public.mensajes to authenticated;


-- ============================================================
--  6) OPORTUNIDADES (embudo de 5 etapas)
-- ============================================================
create table public.oportunidades (
  id                   bigint generated always as identity primary key,
  negocio_id           uuid not null references public.negocios (id) on delete cascade,
  contacto_id          bigint not null references public.contactos (id) on delete cascade,
  conversacion_id      bigint references public.conversaciones (id) on delete set null,
  titulo               text not null,
  etapa                text not null default 'nueva'
                         check (etapa in ('nueva', 'contactado', 'propuesta', 'ganada', 'perdida')),
  monto_estimado       numeric(12, 2) not null default 0,
  monto_final          numeric(12, 2),
  motivo_perdida       text,
  agente_id            uuid not null references auth.users (id) on delete cascade,
  proxima_accion       text not null,
  fecha_proxima_accion date,
  creado_en            timestamptz not null default now(),
  -- Cuándo pasó a Ganada o Perdida (para el reporte del mes)
  cerrada_en           timestamptz,

  constraint oportunidades_titulo check (char_length(trim(titulo)) between 1 and 160),
  constraint oportunidades_montos check (monto_estimado >= 0 and (monto_final is null or monto_final >= 0)),
  -- Reglas del PRD: próxima acción obligatoria, monto final al ganar y motivo al perder
  constraint oportunidades_proxima_accion check (char_length(trim(proxima_accion)) between 1 and 300),
  constraint oportunidades_ganada_con_monto check (etapa <> 'ganada' or monto_final is not null),
  constraint oportunidades_perdida_con_motivo
    check (etapa <> 'perdida' or char_length(trim(coalesce(motivo_perdida, ''))) between 1 and 500)
);

comment on table public.oportunidades is 'Oportunidades de venta. Exigen próxima acción, monto al ganar y motivo al perder.';

create index oportunidades_negocio_idx on public.oportunidades (negocio_id, etapa);
create index oportunidades_agente_idx on public.oportunidades (agente_id);
create index oportunidades_contacto_idx on public.oportunidades (contacto_id);
create index oportunidades_conversacion_idx on public.oportunidades (conversacion_id);

alter table public.oportunidades enable row level security;

-- Dueño: todas. Agente: las suyas.
create policy "Ver mis oportunidades" on public.oportunidades for select to authenticated
  using (
    negocio_id in (select privado.negocios_con_permiso('conversaciones.todas'))
    or (negocio_id in (select privado.negocios_con_permiso('conversaciones.ver')) and agente_id = (select auth.uid()))
  );

create policy "Crear mis oportunidades" on public.oportunidades for insert to authenticated
  with check (
    negocio_id in (select privado.negocios_con_permiso('conversaciones.todas'))
    or (negocio_id in (select privado.negocios_con_permiso('conversaciones.ver')) and agente_id = (select auth.uid()))
  );

create policy "Editar mis oportunidades" on public.oportunidades for update to authenticated
  using (
    negocio_id in (select privado.negocios_con_permiso('conversaciones.todas'))
    or (negocio_id in (select privado.negocios_con_permiso('conversaciones.ver')) and agente_id = (select auth.uid()))
  )
  with check (
    negocio_id in (select privado.negocios_con_permiso('conversaciones.todas'))
    or (negocio_id in (select privado.negocios_con_permiso('conversaciones.ver')) and agente_id = (select auth.uid()))
  );

revoke all on public.oportunidades from anon, authenticated;
grant select, insert on public.oportunidades to authenticated;
grant update (titulo, etapa, monto_estimado, monto_final, motivo_perdida, agente_id, proxima_accion, fecha_proxima_accion)
  on public.oportunidades to authenticated;


-- ============================================================
--  7) RESPUESTAS RÁPIDAS
-- ============================================================
create table public.respuestas_rapidas (
  id         bigint generated always as identity primary key,
  negocio_id uuid not null references public.negocios (id) on delete cascade,
  titulo     text not null check (char_length(trim(titulo)) between 1 and 80),
  -- Puede llevar las variables {nombre} y {agente}
  texto      text not null check (char_length(trim(texto)) between 1 and 2000),
  creado_en  timestamptz not null default now()
);

comment on table public.respuestas_rapidas is 'Textos guardados. Todos los usan; solo el Dueño los edita.';

create index respuestas_rapidas_negocio_idx on public.respuestas_rapidas (negocio_id, titulo);

alter table public.respuestas_rapidas enable row level security;

create policy "Ver respuestas rápidas de mi negocio" on public.respuestas_rapidas for select to authenticated
  using (negocio_id in (select privado.negocios_con_permiso('conversaciones.ver')));
create policy "Crear respuestas rápidas" on public.respuestas_rapidas for insert to authenticated
  with check (negocio_id in (select privado.negocios_con_permiso('respuestas.editar')));
create policy "Editar respuestas rápidas" on public.respuestas_rapidas for update to authenticated
  using (negocio_id in (select privado.negocios_con_permiso('respuestas.editar')))
  with check (negocio_id in (select privado.negocios_con_permiso('respuestas.editar')));
create policy "Borrar respuestas rápidas" on public.respuestas_rapidas for delete to authenticated
  using (negocio_id in (select privado.negocios_con_permiso('respuestas.editar')));

revoke all on public.respuestas_rapidas from anon, authenticated;
grant select, insert, delete on public.respuestas_rapidas to authenticated;
grant update (titulo, texto) on public.respuestas_rapidas to authenticated;


-- ============================================================
--  8) EVENTOS DE ZERNIO (webhooks recibidos)
-- ============================================================
--  Zernio entrega cada aviso "al menos una vez": puede repetirlo. Guardamos el id
--  de cada evento para procesarlo una sola vez.
create table public.eventos_zernio (
  id_evento    text primary key check (char_length(id_evento) between 1 and 300),
  tipo         text not null check (char_length(tipo) <= 100),
  negocio_id   uuid references public.negocios (id) on delete cascade,
  recibido_en  timestamptz not null default now(),
  procesado_en timestamptz,
  error        text check (char_length(error) <= 1000),
  -- Contenido del aviso. Se borra cuando ya se procesó bien.
  datos        jsonb
);

comment on table public.eventos_zernio is 'Avisos recibidos de Zernio. Evita procesar dos veces el mismo evento.';

create index eventos_zernio_negocio_idx on public.eventos_zernio (negocio_id, recibido_en desc);
create index eventos_zernio_pendientes_idx on public.eventos_zernio (recibido_en) where procesado_en is null;

alter table public.eventos_zernio enable row level security;
-- Sin reglas: solo las funciones del servidor leen y escriben aquí.
revoke all on public.eventos_zernio from anon, authenticated;


-- ============================================================
--  9) TIEMPO REAL
-- ============================================================
--  La bandeja y el chat se actualizan solos. Cada persona recibe solo los
--  cambios de las filas que sus reglas RLS le dejan ver.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.conversaciones;
    alter publication supabase_realtime add table public.mensajes;
  end if;
end;
$$;
