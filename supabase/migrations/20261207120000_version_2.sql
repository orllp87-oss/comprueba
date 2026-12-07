-- ============================================================
--  Tratto · Versión 2
-- ============================================================
--  Agrega ocho funciones al CRM:
--    1) Plantillas de WhatsApp   -> escribirle al cliente pasadas las 24 horas
--    2) Adjuntos salientes       -> enviar fotos, documentos, audios y videos
--    3) Horario y traspaso       -> la IA solo fuera de horario y pasa el chat a una persona
--    4) Etiquetas                -> marcar y filtrar conversaciones
--    5) Recordatorios            -> avisos de seguimiento en la campana
--    6) Asignación automática    -> repartir las conversaciones nuevas por turnos
--    7) Campañas                 -> una plantilla de WhatsApp a muchos contactos
--    8) Unir contactos           -> juntar a la misma persona de dos canales
--
--  Permisos nuevos (solo el Dueño): campanas.gestionar y etiquetas.editar.
--  El horario, el reparto y los recordatorios se cambian con negocio.editar.
-- ============================================================

insert into public.permisos_rol (rol, permiso) values
  ('dueno', 'campanas.gestionar'),
  ('dueno', 'etiquetas.editar')
on conflict do nothing;


-- ============================================================
--  A) COLUMNAS NUEVAS
-- ============================================================
-- La IA pasó el chat a una persona (el cliente lo pidió o la IA no sabía la respuesta)
alter table public.conversaciones add column pide_persona boolean not null default false;
-- Último recordatorio de "cliente sin respuesta" (para no repetirlo)
alter table public.conversaciones add column recordada_en timestamptz;
-- Plantilla de WhatsApp con la que salió el mensaje: { nombre, idioma, variables }
alter table public.mensajes add column plantilla jsonb;
-- Día del último recordatorio de la próxima acción
alter table public.oportunidades add column recordado_el date;

-- La IA: ¿responde siempre o solo fuera del horario de atención? ¿pasa el chat a una persona?
alter table public.ajustes_ia add column solo_fuera_de_horario boolean not null default false;
alter table public.ajustes_ia add column traspaso boolean not null default true;


-- ============================================================
--  B) HORARIO, REPARTO Y RECORDATORIOS (una fila por negocio)
-- ============================================================
create table public.ajustes_atencion (
  negocio_id            uuid primary key references public.negocios (id) on delete cascade,
  -- Horario de atención (la IA lo usa cuando está en "solo fuera de horario")
  usar_horario          boolean not null default false,
  zona                  text not null default 'America/Guayaquil' check (char_length(zona) between 1 and 60),
  -- Días que se atiende: 1 = lunes ... 7 = domingo
  dias                  smallint[] not null default '{1,2,3,4,5}' check (dias <@ '{1,2,3,4,5,6,7}'::smallint[]),
  abre                  time not null default '09:00',
  cierra                time not null default '18:00',
  -- Repartir las conversaciones nuevas por turnos entre los agentes
  asignacion_automatica boolean not null default false,
  ultimo_asignado       uuid,
  -- Avisar cuando un cliente lleva estas horas sin respuesta (0 = no avisar)
  horas_sin_respuesta   integer not null default 0 check (horas_sin_respuesta between 0 and 72),
  -- Avisar el día que vence la próxima acción de una oportunidad
  recordar_oportunidades boolean not null default true,
  actualizado_en        timestamptz not null default now()
);

comment on table public.ajustes_atencion is 'Horario de atención, reparto automático y recordatorios de cada negocio.';

alter table public.ajustes_atencion enable row level security;

create policy "Ver ajustes de atención de mi negocio" on public.ajustes_atencion for select to authenticated
  using (negocio_id in (select privado.negocios_con_permiso('conversaciones.ver')));
create policy "Crear ajustes de atención" on public.ajustes_atencion for insert to authenticated
  with check (negocio_id in (select privado.negocios_con_permiso('negocio.editar')));
create policy "Editar ajustes de atención" on public.ajustes_atencion for update to authenticated
  using (negocio_id in (select privado.negocios_con_permiso('negocio.editar')))
  with check (negocio_id in (select privado.negocios_con_permiso('negocio.editar')));

revoke all on public.ajustes_atencion from anon, authenticated;
grant select on public.ajustes_atencion to authenticated;
grant insert (negocio_id, usar_horario, zona, dias, abre, cierra, asignacion_automatica, horas_sin_respuesta, recordar_oportunidades, actualizado_en),
      -- (negocio_id va en la lista porque la app guarda con "upsert"; el RLS impide cambiarlo por el de otro negocio)
      update (negocio_id, usar_horario, zona, dias, abre, cierra, asignacion_automatica, horas_sin_respuesta, recordar_oportunidades, actualizado_en)
  on public.ajustes_atencion to authenticated;

-- ¿El negocio está atendiendo ahora? (sin horario configurado, siempre sí)
create or replace function privado.en_horario(p_negocio uuid)
returns boolean
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_a     public.ajustes_atencion%rowtype;
  v_ahora timestamp;
  v_hora  time;
begin
  select * into v_a from public.ajustes_atencion a where a.negocio_id = p_negocio;
  if not found or not v_a.usar_horario then
    return true;
  end if;
  begin
    v_ahora := now() at time zone v_a.zona;
  exception when others then
    v_ahora := now() at time zone 'UTC';
  end;
  v_hora := v_ahora::time;
  if not (extract(isodow from v_ahora)::smallint = any (v_a.dias)) then
    return false;
  end if;
  -- Si cierra después de medianoche (ej. 18:00 a 02:00), el horario cruza el día
  if v_a.cierra > v_a.abre then
    return v_hora >= v_a.abre and v_hora < v_a.cierra;
  end if;
  return v_hora >= v_a.abre or v_hora < v_a.cierra;
end;
$$;

-- A quién le toca la siguiente conversación nueva (por turnos entre los agentes activos).
-- Devuelve null si el reparto está apagado o no hay agentes.
create or replace function privado.siguiente_agente(p_negocio uuid)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_a      public.ajustes_atencion%rowtype;
  v_agente uuid;
begin
  select * into v_a from public.ajustes_atencion a where a.negocio_id = p_negocio for update;
  if not found or not v_a.asignacion_automatica then
    return null;
  end if;
  select m.usuario_id into v_agente
  from public.miembros m
  where m.negocio_id = p_negocio and m.activo and m.rol <> 'dueno'
    and exists (select 1 from public.permisos_rol p where p.rol = m.rol and p.permiso = 'conversaciones.ver')
  -- Primero los que vienen después del último que recibió una; si no hay, se vuelve a empezar
  order by (v_a.ultimo_asignado is not null and m.usuario_id > v_a.ultimo_asignado) desc, m.usuario_id
  limit 1;
  if v_agente is not null then
    update public.ajustes_atencion set ultimo_asignado = v_agente where negocio_id = p_negocio;
  end if;
  return v_agente;
end;
$$;


-- ============================================================
--  C) ETIQUETAS
-- ============================================================
create table public.etiquetas (
  id         bigint generated always as identity primary key,
  negocio_id uuid not null references public.negocios (id) on delete cascade,
  nombre     text not null check (char_length(trim(nombre)) between 1 and 40),
  creado_en  timestamptz not null default now()
);
create unique index etiquetas_nombre_unico on public.etiquetas (negocio_id, lower(trim(nombre)));

comment on table public.etiquetas is 'Etiquetas del negocio para marcar conversaciones. Todos las usan; solo el Dueño las edita.';

alter table public.etiquetas enable row level security;

create policy "Ver etiquetas de mi negocio" on public.etiquetas for select to authenticated
  using (negocio_id in (select privado.negocios_con_permiso('conversaciones.ver')));
create policy "Crear etiquetas" on public.etiquetas for insert to authenticated
  with check (negocio_id in (select privado.negocios_con_permiso('etiquetas.editar')));
create policy "Editar etiquetas" on public.etiquetas for update to authenticated
  using (negocio_id in (select privado.negocios_con_permiso('etiquetas.editar')))
  with check (negocio_id in (select privado.negocios_con_permiso('etiquetas.editar')));
create policy "Borrar etiquetas" on public.etiquetas for delete to authenticated
  using (negocio_id in (select privado.negocios_con_permiso('etiquetas.editar')));

revoke all on public.etiquetas from anon, authenticated;
grant select, insert, delete on public.etiquetas to authenticated;
grant update (nombre) on public.etiquetas to authenticated;

create table public.conversacion_etiquetas (
  conversacion_id bigint not null references public.conversaciones (id) on delete cascade,
  etiqueta_id     bigint not null references public.etiquetas (id) on delete cascade,
  negocio_id      uuid not null references public.negocios (id) on delete cascade,
  primary key (conversacion_id, etiqueta_id)
);
create index conversacion_etiquetas_etiqueta_idx on public.conversacion_etiquetas (etiqueta_id);
create index conversacion_etiquetas_negocio_idx on public.conversacion_etiquetas (negocio_id);

comment on table public.conversacion_etiquetas is 'Etiquetas de cada conversación. Se cambian con etiquetar_conversacion().';

alter table public.conversacion_etiquetas enable row level security;

-- Se ven las etiquetas de las conversaciones que la persona puede ver.
create policy "Ver las etiquetas de mis conversaciones" on public.conversacion_etiquetas for select to authenticated
  using (
    negocio_id in (select privado.negocios_con_permiso('conversaciones.ver'))
    and exists (select 1 from public.conversaciones c where c.id = conversacion_etiquetas.conversacion_id)
  );

revoke all on public.conversacion_etiquetas from anon, authenticated;
grant select on public.conversacion_etiquetas to authenticated;

-- Pone o quita una etiqueta en una conversación que la persona puede ver.
create or replace function privado.etiquetar_conversacion(p_conversacion bigint, p_etiqueta bigint, p_poner boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_c public.conversaciones%rowtype := privado.conversacion_con_acceso(p_conversacion);
begin
  if not exists (select 1 from public.etiquetas e where e.id = p_etiqueta and e.negocio_id = v_c.negocio_id) then
    raise exception 'Esa etiqueta no existe.';
  end if;
  if coalesce(p_poner, true) then
    insert into public.conversacion_etiquetas (conversacion_id, etiqueta_id, negocio_id)
    values (p_conversacion, p_etiqueta, v_c.negocio_id)
    on conflict do nothing;
  else
    delete from public.conversacion_etiquetas where conversacion_id = p_conversacion and etiqueta_id = p_etiqueta;
  end if;
end;
$$;


-- ============================================================
--  D) PLANTILLAS DE WHATSAPP
-- ============================================================
--  Copia de las plantillas que Meta aprobó para cada número. Las trae el
--  servidor desde Zernio (GET /v1/whatsapp/templates). Se crean y se envían a
--  revisión en el panel de Zernio o de Meta, no aquí.
create table public.plantillas_whatsapp (
  id             bigint generated always as identity primary key,
  negocio_id     uuid not null references public.negocios (id) on delete cascade,
  canal_id       bigint not null references public.canales (id) on delete cascade,
  nombre         text not null check (char_length(nombre) between 1 and 512),
  idioma         text not null check (char_length(idioma) between 1 and 20),
  categoria      text check (char_length(categoria) <= 40),
  -- Veredicto de Meta: APPROVED, PENDING, REJECTED, PAUSED... Solo APPROVED se puede enviar
  estado         text not null check (char_length(estado) <= 40),
  -- Texto del mensaje, con las variables {{1}}, {{2}}...
  cuerpo         text not null default '' check (char_length(cuerpo) <= 2000),
  variables      integer not null default 0 check (variables between 0 and 20),
  -- Falso si la plantilla usa algo que esta app todavía no envía (encabezado con
  -- imagen o con variables, botones con variables, variables con nombre)
  compatible     boolean not null default true,
  actualizado_en timestamptz not null default now(),
  unique (canal_id, nombre, idioma)
);
create index plantillas_whatsapp_negocio_idx on public.plantillas_whatsapp (negocio_id);

comment on table public.plantillas_whatsapp is 'Plantillas de WhatsApp aprobadas por Meta. Las sincroniza el servidor desde Zernio.';

alter table public.plantillas_whatsapp enable row level security;

create policy "Ver plantillas de mi negocio" on public.plantillas_whatsapp for select to authenticated
  using (negocio_id in (select privado.negocios_con_permiso('conversaciones.ver')));

revoke all on public.plantillas_whatsapp from anon, authenticated;
grant select on public.plantillas_whatsapp to authenticated;

-- Texto de una plantilla con sus variables puestas.
create or replace function privado.texto_de_plantilla(p_cuerpo text, p_variables text[])
returns text
language plpgsql immutable set search_path = ''
as $$
declare
  v_texto text := coalesce(p_cuerpo, '');
begin
  for i in 1 .. coalesce(array_length(p_variables, 1), 0) loop
    v_texto := replace(v_texto, '{{' || i || '}}', p_variables[i]);
  end loop;
  return v_texto;
end;
$$;

-- Los canales de demostración de WhatsApp traen dos plantillas de ejemplo.
create or replace function privado.plantillas_de_demo()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.es_demo and new.plataforma = 'whatsapp' then
    insert into public.plantillas_whatsapp (negocio_id, canal_id, nombre, idioma, categoria, estado, cuerpo, variables)
    values
      (new.negocio_id, new.id, 'retomar_conversacion', 'es', 'UTILITY', 'APPROVED',
       'Hola {{1}}, seguimos atentos a tu consulta. ¿Te ayudamos a terminar tu pedido?', 1),
      (new.negocio_id, new.id, 'promocion_del_mes', 'es', 'MARKETING', 'APPROVED',
       'Hola, este mes tenemos {{1}}. Responde este mensaje y te contamos más.', 1)
    on conflict (canal_id, nombre, idioma) do nothing;
  end if;
  return new;
end;
$$;

create trigger canales_plantillas_de_demo
  after insert on public.canales
  for each row execute function privado.plantillas_de_demo();

-- Para los canales de demostración que ya existían
insert into public.plantillas_whatsapp (negocio_id, canal_id, nombre, idioma, categoria, estado, cuerpo, variables)
select c.negocio_id, c.id, d.nombre, 'es', d.categoria, 'APPROVED', d.cuerpo, 1
from public.canales c
cross join (values
  ('retomar_conversacion', 'UTILITY', 'Hola {{1}}, seguimos atentos a tu consulta. ¿Te ayudamos a terminar tu pedido?'),
  ('promocion_del_mes', 'MARKETING', 'Hola, este mes tenemos {{1}}. Responde este mensaje y te contamos más.')
) as d (nombre, categoria, cuerpo)
where c.es_demo and c.plataforma = 'whatsapp'
on conflict (canal_id, nombre, idioma) do nothing;

-- El servidor guarda las plantillas que leyó de Zernio para un canal y quita las que ya no existen.
-- p_plantillas: [{ nombre, idioma, categoria, estado, cuerpo, variables, compatible }]
create or replace function privado.zernio_guardar_plantillas(p_canal bigint, p_plantillas jsonb)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_canal public.canales%rowtype;
  v_total integer;
begin
  select * into v_canal from public.canales c where c.id = p_canal;
  if not found or v_canal.plataforma <> 'whatsapp' then
    raise exception 'El canal no es de WhatsApp.';
  end if;

  insert into public.plantillas_whatsapp (negocio_id, canal_id, nombre, idioma, categoria, estado, cuerpo, variables, compatible, actualizado_en)
  select v_canal.negocio_id, v_canal.id, left(t.nombre, 512), left(t.idioma, 20), left(t.categoria, 40),
         left(coalesce(t.estado, 'PENDING'), 40), left(coalesce(t.cuerpo, ''), 2000),
         least(greatest(coalesce(t.variables, 0), 0), 20), coalesce(t.compatible, true), now()
  from jsonb_to_recordset(coalesce(p_plantillas, '[]'::jsonb))
       as t (nombre text, idioma text, categoria text, estado text, cuerpo text, variables integer, compatible boolean)
  where coalesce(t.nombre, '') <> '' and coalesce(t.idioma, '') <> ''
  on conflict (canal_id, nombre, idioma) do update
    set categoria = excluded.categoria, estado = excluded.estado, cuerpo = excluded.cuerpo,
        variables = excluded.variables, compatible = excluded.compatible, actualizado_en = now();
  get diagnostics v_total = row_count;

  delete from public.plantillas_whatsapp p
  where p.canal_id = v_canal.id
    and not exists (
      select 1 from jsonb_to_recordset(coalesce(p_plantillas, '[]'::jsonb)) as t (nombre text, idioma text)
      where t.nombre = p.nombre and t.idioma = p.idioma
    );
  return v_total;
end;
$$;

-- Canales de WhatsApp reales del negocio (para que el servidor traiga sus plantillas).
create or replace function privado.canales_para_plantillas(p_negocio uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform privado.exigir_permiso(p_negocio, 'canales.ver');
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', c.id, 'zernio_account_id', c.zernio_account_id, 'nombre', c.nombre))
    from public.canales c
    where c.negocio_id = p_negocio and c.plataforma = 'whatsapp' and not c.es_demo and c.estado = 'conectado'
  ), '[]'::jsonb);
end;
$$;


-- ============================================================
--  E) ADJUNTOS SALIENTES (archivos en Supabase Storage)
-- ============================================================
--  Los archivos que envía el equipo se guardan en el depósito privado "adjuntos",
--  en la carpeta  <negocio>/<conversación>/<archivo>. El servidor le pasa a
--  Zernio un enlace temporal firmado para que la plataforma lo descargue.
insert into storage.buckets (id, name, public, file_size_limit)
values ('adjuntos', 'adjuntos', false, 16777216)
on conflict (id) do nothing;

-- Cada persona sube y ve archivos solo en las conversaciones que puede ver.
create policy "Ver adjuntos de mis conversaciones" on storage.objects for select to authenticated
  using (
    bucket_id = 'adjuntos'
    and (storage.foldername(name))[1] in (select privado.negocios_con_permiso('conversaciones.ver')::text)
    and exists (select 1 from public.conversaciones c where c.id::text = (storage.foldername(name))[2])
  );
create policy "Subir adjuntos a mis conversaciones" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'adjuntos'
    and (storage.foldername(name))[1] in (select privado.negocios_con_permiso('conversaciones.ver')::text)
    and exists (select 1 from public.conversaciones c where c.id::text = (storage.foldername(name))[2])
  );


-- ============================================================
--  F) ENVÍO: texto, adjunto o plantilla
-- ============================================================
--  preparar_envio() ahora acepta un adjunto o una plantilla de WhatsApp.
--  Se borra la versión anterior (misma función con menos datos).
drop function public.preparar_envio(bigint, text, uuid);
drop function privado.preparar_envio(bigint, text, uuid);

-- p_adjunto:   { tipo: image|video|audio|file, ruta, mime, nombre } (archivo ya subido al depósito)
-- p_plantilla: id de una plantilla aprobada del canal; p_variables, sus valores en orden
create function privado.preparar_envio(
  p_conversacion bigint, p_texto text, p_clave uuid,
  p_adjunto jsonb default null, p_plantilla bigint default null, p_variables text[] default null
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_yo        uuid := (select auth.uid());
  v_c         public.conversaciones%rowtype := privado.conversacion_con_acceso(p_conversacion);
  v_texto     text := trim(coalesce(p_texto, ''));
  v_mensaje   bigint;
  v_p         public.plantillas_whatsapp%rowtype;
  v_adjuntos  jsonb := '[]'::jsonb;
  v_plantilla jsonb;
  v_tipo      text;
  v_ruta      text;
begin
  if p_clave is null then
    raise exception 'Falta la clave del envío.';
  end if;

  -- ¿Ya se había pedido este mismo envío? Se devuelve el mismo mensaje.
  select m.id into v_mensaje from public.mensajes m where m.idempotency_key = p_clave;
  if found then
    if not exists (select 1 from public.mensajes m where m.id = v_mensaje and m.conversacion_id = p_conversacion and m.autor_id = v_yo) then
      raise exception 'Esa clave de envío ya se usó en otro mensaje.';
    end if;
    return privado.datos_de_envio(v_mensaje, true);
  end if;

  if v_c.estado = 'cerrada' then
    raise exception 'Esta conversación está cerrada. Reábrela para responder.';
  end if;

  if p_plantilla is not null then
    -- ---------- Plantilla de WhatsApp: se puede enviar con la ventana cerrada ----------
    select * into v_p from public.plantillas_whatsapp p where p.id = p_plantilla and p.canal_id = v_c.canal_id;
    if not found then
      raise exception 'Esa plantilla no es de este canal de WhatsApp.';
    end if;
    if v_p.estado <> 'APPROVED' or not v_p.compatible then
      raise exception 'Esa plantilla todavía no se puede enviar.';
    end if;
    if coalesce(array_length(p_variables, 1), 0) <> v_p.variables then
      raise exception 'Completa los % datos de la plantilla.', v_p.variables;
    end if;
    if exists (select 1 from unnest(coalesce(p_variables, '{}'::text[])) v where char_length(trim(coalesce(v, ''))) not between 1 and 300) then
      raise exception 'Cada dato de la plantilla debe tener de 1 a 300 caracteres.';
    end if;
    v_texto := privado.texto_de_plantilla(v_p.cuerpo, p_variables);
    v_plantilla := jsonb_build_object('nombre', v_p.nombre, 'idioma', v_p.idioma, 'variables', to_jsonb(coalesce(p_variables, '{}'::text[])));
  else
    -- ---------- Texto, con o sin un adjunto ----------
    if p_adjunto is not null then
      v_tipo := p_adjunto ->> 'tipo';
      v_ruta := p_adjunto ->> 'ruta';
      if v_tipo is null or v_tipo not in ('image', 'video', 'audio', 'file') then
        raise exception 'Ese tipo de archivo no se puede enviar.';
      end if;
      if v_ruta is null or v_ruta not like v_c.negocio_id::text || '/' || p_conversacion::text || '/%'
         or not exists (select 1 from storage.objects o where o.bucket_id = 'adjuntos' and o.name = v_ruta) then
        raise exception 'No encontramos el archivo. Vuelve a adjuntarlo.';
      end if;
      if v_c.plataforma = 'bluesky' then
        raise exception 'Bluesky no permite enviar archivos por mensaje.';
      end if;
      if v_c.plataforma = 'tiktok' and (v_tipo <> 'image' or v_texto <> '') then
        raise exception 'TikTok solo permite enviar una imagen sin texto, o solo texto.';
      end if;
      v_adjuntos := jsonb_build_array(jsonb_build_object(
        'tipo', v_tipo, 'ruta', v_ruta,
        'mime', left(coalesce(p_adjunto ->> 'mime', ''), 120),
        'nombre', left(coalesce(nullif(trim(p_adjunto ->> 'nombre'), ''), 'Archivo'), 200)
      ));
      if char_length(v_texto) > 1000 then
        raise exception 'El texto que acompaña al archivo puede tener hasta 1000 caracteres.';
      end if;
    elsif char_length(v_texto) not between 1 and 4000 then
      raise exception 'Escribe un mensaje de 1 a 4000 caracteres.';
    end if;
    perform privado.exigir_ventana(v_c);
  end if;

  insert into public.mensajes (negocio_id, conversacion_id, direccion, texto, adjuntos, plantilla, estado, autor_id, idempotency_key, intentos)
  values (v_c.negocio_id, p_conversacion, 'saliente', nullif(v_texto, ''), v_adjuntos, v_plantilla, 'enviando', v_yo, p_clave, 1)
  returning id into v_mensaje;

  -- Al responder una conversación sin asignar, queda asignada a quien responde.
  -- Si la IA había pedido una persona, ya la tiene.
  update public.conversaciones
     set agente_id = coalesce(agente_id, v_yo),
         no_leidos = 0,
         pide_persona = false,
         ultimo_mensaje_en = now(),
         ultimo_texto = privado.vista_previa(v_texto, v_adjuntos)
   where id = p_conversacion;

  return privado.datos_de_envio(v_mensaje, false);
end;
$$;

create function public.preparar_envio(
  p_conversacion bigint, p_texto text, p_clave uuid,
  p_adjunto jsonb default null, p_plantilla bigint default null, p_variables text[] default null
)
returns jsonb language sql security invoker set search_path = ''
as $$ select privado.preparar_envio(p_conversacion, p_texto, p_clave, p_adjunto, p_plantilla, p_variables) $$;

-- Reintentar: las plantillas no dependen de la ventana de 24 horas.
create or replace function privado.reintentar_envio(p_mensaje bigint)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_yo uuid := (select auth.uid());
  v_m  public.mensajes%rowtype;
  v_c  public.conversaciones%rowtype;
begin
  select * into v_m from public.mensajes m where m.id = p_mensaje for update;
  if not found then
    raise exception 'No tienes acceso a esta conversación.' using errcode = '42501';
  end if;
  v_c := privado.conversacion_con_acceso(v_m.conversacion_id);

  if v_m.direccion <> 'saliente' or v_m.idempotency_key is null then
    raise exception 'Este mensaje no se puede reintentar.';
  end if;
  if v_m.autor_id is distinct from v_yo and not privado.tiene_permiso(v_c.negocio_id, 'conversaciones.todas') then
    raise exception 'Solo quien escribió el mensaje puede reintentarlo.' using errcode = '42501';
  end if;
  if v_m.estado <> 'fallo' then
    return privado.datos_de_envio(p_mensaje, true);
  end if;
  if v_c.estado = 'cerrada' then
    raise exception 'Esta conversación está cerrada. Reábrela para responder.';
  end if;
  if v_m.plantilla is null then
    perform privado.exigir_ventana(v_c);
  end if;

  update public.mensajes set estado = 'enviando', error = null, intentos = intentos + 1 where id = p_mensaje;
  return privado.datos_de_envio(p_mensaje, false) || jsonb_build_object('reintento', true);
end;
$$;

-- El mensaje de WhatsApp con la ventana cerrada ahora ofrece la plantilla.
create or replace function privado.exigir_ventana(p_c public.conversaciones)
returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  if p_c.plataforma = 'whatsapp'
     and (p_c.ultimo_entrante_en is null or p_c.ultimo_entrante_en < now() - interval '24 hours') then
    raise exception 'Pasaron más de 24 horas. WhatsApp solo permite enviar una plantilla aprobada.'
      using errcode = 'P0001', hint = 'ventana_cerrada';
  end if;
  if p_c.plataforma in ('instagram', 'facebook')
     and (p_c.ultimo_entrante_en is null or p_c.ultimo_entrante_en < now() - interval '7 days') then
    raise exception 'Pasaron más de 7 días desde el último mensaje del cliente. La plataforma ya no permite responderle hasta que vuelva a escribir.'
      using errcode = 'P0001', hint = 'ventana_cerrada';
  end if;
  if p_c.plataforma = 'tiktok' then
    if p_c.ultimo_entrante_en is null or p_c.ultimo_entrante_en < now() - interval '48 hours' then
      raise exception 'Pasaron más de 48 horas. TikTok solo permite responder dentro de las 48 horas siguientes al último mensaje del cliente.'
        using errcode = 'P0001', hint = 'ventana_cerrada';
    end if;
    -- TikTok acepta hasta 10 respuestas después de cada mensaje del cliente
    if (select count(*) from public.mensajes m
         where m.conversacion_id = p_c.id and m.direccion = 'saliente' and m.estado <> 'fallo'
           and m.creado_en > p_c.ultimo_entrante_en) >= 10 then
      raise exception 'TikTok permite hasta 10 respuestas después de cada mensaje del cliente. Espera a que vuelva a escribir.'
        using errcode = 'P0001', hint = 'ventana_cerrada';
    end if;
  end if;
end;
$$;


-- ============================================================
--  G) MENSAJE ENTRANTE: reparto automático de las conversaciones nuevas
-- ============================================================
--  Igual que antes, más: con el reparto encendido, el primer mensaje de una
--  conversación sin agente la asigna al agente que sigue en el turno.
create or replace function privado.zernio_mensaje_entrante(p jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_negocio    uuid := (p ->> 'negocio')::uuid;
  v_conv       bigint;
  v_creada     boolean;
  v_mensaje    bigint;
  v_fecha      timestamptz := coalesce((p ->> 'fecha')::timestamptz, now());
  v_adjuntos   jsonb := coalesce(p -> 'adjuntos', '[]'::jsonb);
  v_texto      text := nullif(left(p ->> 'texto', 10000), '');
  v_silencioso boolean := coalesce((p ->> 'silencioso')::boolean, false);
  v_reaccion   boolean := coalesce((p ->> 'reaccion')::boolean, false);
  v_previa     text;
  v_c          public.conversaciones%rowtype;
  v_contacto   text;
  v_enlace     text;
  v_turno      uuid;
begin
  if jsonb_typeof(v_adjuntos) <> 'array' then
    v_adjuntos := '[]'::jsonb;
  end if;

  select o_id, o_creada into v_conv, v_creada
  from privado.asegurar_conversacion(
    v_negocio, p ->> 'cuenta', p ->> 'plataforma', p ->> 'cuenta_nombre', p ->> 'conversacion',
    p ->> 'participante_id', p ->> 'participante_nombre', p ->> 'participante_usuario', p ->> 'telefono'
  );

  -- Si el mensaje ya estaba guardado (evento repetido o respaldo), no se duplica
  insert into public.mensajes (negocio_id, conversacion_id, zernio_message_id, direccion, texto, adjuntos, estado, creado_en)
  values (v_negocio, v_conv, nullif(p ->> 'mensaje_id', ''), 'entrante', v_texto, v_adjuntos, 'entregado', v_fecha)
  on conflict (conversacion_id, zernio_message_id) where zernio_message_id is not null do nothing
  returning id into v_mensaje;

  if v_mensaje is null then
    return jsonb_build_object('nuevo', false, 'conversacion_id', v_conv);
  end if;

  v_previa := privado.vista_previa(v_texto, v_adjuntos);

  select * into v_c from public.conversaciones c where c.id = v_conv for update;

  -- Reparto por turnos: solo en el primer mensaje del cliente y si nadie la tiene
  if not v_silencioso and v_c.agente_id is null and v_c.ultimo_entrante_en is null then
    v_turno := privado.siguiente_agente(v_negocio);
  end if;

  update public.conversaciones c
     set no_leidos          = c.no_leidos + case when v_silencioso then 0 else 1 end,
         ultimo_texto       = case when c.ultimo_mensaje_en is null or v_fecha >= c.ultimo_mensaje_en then v_previa else c.ultimo_texto end,
         ultimo_mensaje_en  = greatest(coalesce(c.ultimo_mensaje_en, v_fecha), v_fecha),
         ultimo_entrante_en = case when v_reaccion then c.ultimo_entrante_en
                                   else greatest(coalesce(c.ultimo_entrante_en, v_fecha), v_fecha) end,
         -- Si estaba cerrada y el cliente vuelve a escribir, se reabre sola con el mismo agente
         -- (si ese agente ya no está activo, queda sin asignar)
         estado             = case when v_silencioso then c.estado else 'abierta' end,
         cerrada_en         = case when v_silencioso then c.cerrada_en else null end,
         agente_id          = case when c.agente_id is not null and not privado.es_miembro_activo(c.negocio_id, c.agente_id)
                                   then null else coalesce(c.agente_id, v_turno) end
   where c.id = v_conv
   returning * into v_c;

  -- Avisos en la campana
  if not v_silencioso then
    select k.nombre into v_contacto from public.contactos k where k.id = v_c.contacto_id;
    v_enlace := '/conversaciones/' || v_conv;
    if v_turno is not null then
      perform privado.avisar(v_turno, v_negocio, 'Conversación nueva para ti', v_contacto || ': ' || v_previa, v_enlace);
    elsif v_creada then
      perform privado.avisar_con_permiso(v_negocio, 'conversaciones.ver', 'Conversación nueva sin asignar', v_contacto || ': ' || v_previa, v_enlace);
    elsif v_c.agente_id is not null then
      perform privado.avisar(v_c.agente_id, v_negocio, 'Mensaje nuevo de ' || v_contacto, v_previa, v_enlace);
    else
      perform privado.avisar_con_permiso(v_negocio, 'conversaciones.todas', 'Mensaje nuevo de ' || v_contacto, v_previa, v_enlace);
    end if;
  end if;

  return jsonb_build_object('nuevo', true, 'conversacion_id', v_conv, 'mensaje_id', v_mensaje, 'conversacion_creada', v_creada);
end;
$$;


-- ============================================================
--  H) LA IA: horario de atención y traspaso a una persona
-- ============================================================
--  Igual que antes, más: si la IA está en "solo fuera de horario" y el negocio
--  está atendiendo, no responde. Devuelve también si puede pasar el chat a una persona.
create or replace function privado.zernio_ia_contexto(p_conversacion bigint, p_mensaje bigint)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_c       public.conversaciones%rowtype;
  v_a       public.ajustes_ia%rowtype;
  v_m       public.mensajes%rowtype;
begin
  select * into v_c from public.conversaciones c where c.id = p_conversacion;
  if not found or v_c.ia_pausada or v_c.estado = 'cerrada' then
    return null;
  end if;
  select * into v_a from public.ajustes_ia a where a.negocio_id = v_c.negocio_id;
  if not found or not v_a.activa then
    return null;
  end if;
  -- En horario de atención responde el equipo
  if v_a.solo_fuera_de_horario and privado.en_horario(v_c.negocio_id) then
    return null;
  end if;

  select * into v_m from public.mensajes m
  where m.id = p_mensaje and m.conversacion_id = p_conversacion and m.direccion = 'entrante';
  -- Solo mensajes recientes: los que recupera el respaldo horas después no se contestan solos
  if not found or v_m.creado_en < now() - interval '15 minutes' then
    return null;
  end if;
  -- Las reacciones (👍) no se contestan
  if coalesce(v_m.adjuntos -> 0 ->> 'tipo', '') = 'reaction' then
    return null;
  end if;
  -- Si el cliente escribió otro mensaje después, responde ese (así no salen dos respuestas)
  if exists (
    select 1 from public.mensajes x
    where x.conversacion_id = p_conversacion and x.id <> v_m.id
      and (x.creado_en, x.id) > (v_m.creado_en, v_m.id)
      and (x.direccion = 'saliente' or coalesce(x.adjuntos -> 0 ->> 'tipo', '') <> 'reaction')
  ) then
    return null;
  end if;

  return jsonb_build_object(
    'negocio_id', v_c.negocio_id,
    'negocio', (select n.nombre from public.negocios n where n.id = v_c.negocio_id),
    'plataforma', v_c.plataforma,
    'contacto', (select k.nombre from public.contactos k where k.id = v_c.contacto_id),
    'instrucciones', v_a.instrucciones,
    'traspaso', v_a.traspaso,
    'mensajes', (
      select coalesce(jsonb_agg(jsonb_build_object('direccion', t.direccion, 'texto', t.texto, 'adjuntos', t.adjuntos) order by t.creado_en, t.id), '[]'::jsonb)
      from (
        select m.direccion, m.texto, m.adjuntos, m.creado_en, m.id
        from public.mensajes m
        where m.conversacion_id = p_conversacion and m.estado <> 'fallo'
        order by m.creado_en desc, m.id desc
        limit 20
      ) t
    )
  );
end;
$$;

-- La IA pasa el chat a una persona: deja de responder esa conversación y avisa al equipo.
create or replace function privado.zernio_ia_traspaso(p_conversacion bigint)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_c        public.conversaciones%rowtype;
  v_contacto text;
begin
  update public.conversaciones set ia_pausada = true, pide_persona = true
   where id = p_conversacion
   returning * into v_c;
  if not found then
    return;
  end if;
  select k.nombre into v_contacto from public.contactos k where k.id = v_c.contacto_id;
  if v_c.agente_id is not null and privado.es_miembro_activo(v_c.negocio_id, v_c.agente_id) then
    perform privado.avisar(v_c.agente_id, v_c.negocio_id, 'Un cliente necesita a una persona', v_contacto, '/conversaciones/' || p_conversacion);
  else
    perform privado.avisar_con_permiso(v_c.negocio_id, 'conversaciones.ver', 'Un cliente necesita a una persona', v_contacto, '/conversaciones/' || p_conversacion);
  end if;
end;
$$;

-- Al reactivar la IA, la conversación ya no espera a una persona.
create or replace function privado.pausar_ia(p_conversacion bigint, p_pausar boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_c public.conversaciones%rowtype := privado.conversacion_con_acceso(p_conversacion);
begin
  update public.conversaciones
     set ia_pausada   = coalesce(p_pausar, true),
         pide_persona = case when coalesce(p_pausar, true) then pide_persona else false end,
         agente_id    = case when coalesce(p_pausar, true) then coalesce(agente_id, (select auth.uid())) else agente_id end
   where id = v_c.id;
end;
$$;


-- ============================================================
--  I) UNIR CONTACTOS
-- ============================================================
--  Junta dos contactos que son la misma persona: todo lo del duplicado
--  (canales, conversaciones y oportunidades) pasa al principal.
create or replace function privado.unir_contactos(p_principal bigint, p_duplicado bigint)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_a public.contactos%rowtype;
  v_b public.contactos%rowtype;
begin
  if p_principal = p_duplicado then
    raise exception 'Elige dos contactos distintos.';
  end if;
  -- Se bloquean siempre en el mismo orden para que dos uniones a la vez no se traben
  perform 1 from public.contactos c where c.id in (p_principal, p_duplicado) order by c.id for update;
  select * into v_a from public.contactos c where c.id = p_principal;
  select * into v_b from public.contactos c where c.id = p_duplicado;
  if v_a.id is null or v_b.id is null or v_a.negocio_id <> v_b.negocio_id then
    raise exception 'No encontramos esos contactos.';
  end if;
  perform privado.exigir_permiso(v_a.negocio_id, 'conversaciones.todas');

  update public.contacto_identidades set contacto_id = p_principal where contacto_id = p_duplicado;
  update public.conversaciones set contacto_id = p_principal where contacto_id = p_duplicado;
  update public.oportunidades set contacto_id = p_principal where contacto_id = p_duplicado;
  update public.campana_destinatarios set contacto_id = p_principal where contacto_id = p_duplicado;

  -- El principal conserva sus datos y toma del duplicado los que le faltan
  update public.contactos
     set telefono = coalesce(v_a.telefono, v_b.telefono),
         email    = coalesce(v_a.email, v_b.email),
         notas    = left(nullif(concat_ws(E'\n', nullif(trim(coalesce(v_a.notas, '')), ''), nullif(trim(coalesce(v_b.notas, '')), '')), ''), 4000),
         nombre   = case when v_a.nombre = 'Contacto sin nombre' then v_b.nombre else v_a.nombre end
   where id = p_principal;

  delete from public.contactos where id = p_duplicado;
end;
$$;


-- ============================================================
--  J) CAMPAÑAS (una plantilla de WhatsApp a muchos contactos)
-- ============================================================
create table public.campanas (
  id                  bigint generated always as identity primary key,
  negocio_id          uuid not null references public.negocios (id) on delete cascade,
  nombre              text not null check (char_length(trim(nombre)) between 1 and 120),
  canal_id            bigint not null references public.canales (id) on delete cascade,
  plantilla_nombre    text not null,
  plantilla_idioma    text not null,
  -- Valores de las variables de la plantilla (los mismos para todos)
  variables           text[] not null default '{}',
  -- Texto que recibe cada persona (para verlo en el historial)
  texto               text not null default '',
  -- Etiqueta con la que se eligieron los destinatarios (vacío = todos)
  etiqueta_id         bigint references public.etiquetas (id) on delete set null,
  estado              text not null default 'borrador'
                        check (estado in ('borrador', 'enviando', 'enviada', 'cancelada', 'fallo')),
  -- Id del envío masivo en Zernio (POST /v1/broadcasts)
  zernio_broadcast_id text,
  total               integer not null default 0,
  enviados            integer not null default 0,
  entregados          integer not null default 0,
  leidos              integer not null default 0,
  fallidos            integer not null default 0,
  error               text check (char_length(error) <= 500),
  creado_por          uuid references auth.users (id) on delete set null,
  creado_en           timestamptz not null default now(),
  enviada_en          timestamptz
);
create index campanas_negocio_idx on public.campanas (negocio_id, creado_en desc);
create index campanas_canal_idx on public.campanas (canal_id);
create index campanas_etiqueta_idx on public.campanas (etiqueta_id) where etiqueta_id is not null;
create index campanas_creado_por_idx on public.campanas (creado_por) where creado_por is not null;

comment on table public.campanas is 'Envíos masivos de una plantilla de WhatsApp. Se crean con crear_campana() y los envía el servidor.';

alter table public.campanas enable row level security;

create policy "Ver campañas de mi negocio" on public.campanas for select to authenticated
  using (negocio_id in (select privado.negocios_con_permiso('campanas.gestionar')));
create policy "Borrar campañas sin enviar" on public.campanas for delete to authenticated
  using (estado = 'borrador' and negocio_id in (select privado.negocios_con_permiso('campanas.gestionar')));

revoke all on public.campanas from anon, authenticated;
grant select, delete on public.campanas to authenticated;

create table public.campana_destinatarios (
  id          bigint generated always as identity primary key,
  campana_id  bigint not null references public.campanas (id) on delete cascade,
  negocio_id  uuid not null references public.negocios (id) on delete cascade,
  contacto_id bigint not null references public.contactos (id) on delete cascade,
  -- Teléfono con código de país y "+" (formato que pide Zernio)
  telefono    text not null check (telefono ~ '^\+[0-9]{6,15}$'),
  unique (campana_id, telefono)
);
create index campana_destinatarios_negocio_idx on public.campana_destinatarios (negocio_id);
create index campana_destinatarios_contacto_idx on public.campana_destinatarios (contacto_id);

comment on table public.campana_destinatarios is 'A quién se envía cada campaña.';

alter table public.campana_destinatarios enable row level security;

create policy "Ver destinatarios de mis campañas" on public.campana_destinatarios for select to authenticated
  using (negocio_id in (select privado.negocios_con_permiso('campanas.gestionar')));

revoke all on public.campana_destinatarios from anon, authenticated;
grant select on public.campana_destinatarios to authenticated;

-- Crea la campaña en borrador con sus destinatarios: los contactos que escribieron
-- por ese número de WhatsApp (con la etiqueta elegida, si se eligió una).
create or replace function privado.crear_campana(
  p_negocio uuid, p_nombre text, p_plantilla bigint, p_variables text[], p_etiqueta bigint default null
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_p     public.plantillas_whatsapp%rowtype;
  v_id    bigint;
  v_total integer;
begin
  perform privado.exigir_permiso(p_negocio, 'campanas.gestionar');
  if char_length(trim(coalesce(p_nombre, ''))) not between 1 and 120 then
    raise exception 'Escribe un nombre para la campaña.';
  end if;
  select * into v_p from public.plantillas_whatsapp p where p.id = p_plantilla and p.negocio_id = p_negocio;
  if not found or v_p.estado <> 'APPROVED' or not v_p.compatible then
    raise exception 'Elige una plantilla aprobada.';
  end if;
  if coalesce(array_length(p_variables, 1), 0) <> v_p.variables then
    raise exception 'Completa los % datos de la plantilla.', v_p.variables;
  end if;
  if exists (select 1 from unnest(coalesce(p_variables, '{}'::text[])) v where char_length(trim(coalesce(v, ''))) not between 1 and 300) then
    raise exception 'Cada dato de la plantilla debe tener de 1 a 300 caracteres.';
  end if;
  if p_etiqueta is not null and not exists (select 1 from public.etiquetas e where e.id = p_etiqueta and e.negocio_id = p_negocio) then
    raise exception 'Esa etiqueta no existe.';
  end if;

  insert into public.campanas (negocio_id, nombre, canal_id, plantilla_nombre, plantilla_idioma, variables, texto, etiqueta_id, creado_por)
  values (p_negocio, trim(p_nombre), v_p.canal_id, v_p.nombre, v_p.idioma, coalesce(p_variables, '{}'::text[]),
          privado.texto_de_plantilla(v_p.cuerpo, p_variables), p_etiqueta, (select auth.uid()))
  returning id into v_id;

  insert into public.campana_destinatarios (campana_id, negocio_id, contacto_id, telefono)
  select distinct on (i.id_en_plataforma) v_id, p_negocio, c.contacto_id, '+' || i.id_en_plataforma
  from public.conversaciones c
  join public.contacto_identidades i
    on i.contacto_id = c.contacto_id and i.plataforma = 'whatsapp' and i.id_en_plataforma ~ '^[0-9]{6,15}$'
  where c.canal_id = v_p.canal_id
    and (p_etiqueta is null or exists (
      select 1 from public.conversacion_etiquetas e where e.conversacion_id = c.id and e.etiqueta_id = p_etiqueta
    ))
  order by i.id_en_plataforma, c.id
  limit 1000;
  get diagnostics v_total = row_count;

  if v_total = 0 then
    raise exception 'No hay contactos de WhatsApp para esta campaña.';
  end if;
  update public.campanas set total = v_total where id = v_id;
  return jsonb_build_object('id', v_id, 'total', v_total);
end;
$$;

-- Paso 1 del envío: marca la campaña como "enviando" (una sola vez) y devuelve lo
-- que el servidor necesita. En un canal de demostración queda enviada sin llamar a Zernio.
create or replace function privado.campana_para_enviar(p_campana bigint)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_k     public.campanas%rowtype;
  v_canal public.canales%rowtype;
begin
  select * into v_k from public.campanas k where k.id = p_campana for update;
  if not found then
    raise exception 'No encontramos esa campaña.' using errcode = '42501';
  end if;
  perform privado.exigir_permiso(v_k.negocio_id, 'campanas.gestionar');
  if v_k.estado <> 'borrador' then
    raise exception 'Esta campaña ya se envió.';
  end if;
  select * into v_canal from public.canales c where c.id = v_k.canal_id;

  if v_canal.es_demo then
    update public.campanas
       set estado = 'enviada', enviada_en = now(), enviados = 0, entregados = total, leidos = 0, fallidos = 0
     where id = p_campana returning * into v_k;
    return jsonb_build_object('es_demo', true, 'campana', to_jsonb(v_k));
  end if;

  update public.campanas set estado = 'enviando', enviada_en = now() where id = p_campana returning * into v_k;
  return jsonb_build_object(
    'es_demo', false,
    'campana', to_jsonb(v_k),
    'zernio_account_id', v_canal.zernio_account_id,
    'telefonos', (select coalesce(jsonb_agg(d.telefono order by d.id), '[]'::jsonb) from public.campana_destinatarios d where d.campana_id = p_campana)
  );
end;
$$;

-- Datos para consultar en Zernio cómo va una campaña.
create or replace function privado.campana_para_actualizar(p_campana bigint)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_k public.campanas%rowtype;
begin
  select * into v_k from public.campanas k where k.id = p_campana;
  if not found then
    raise exception 'No encontramos esa campaña.' using errcode = '42501';
  end if;
  perform privado.exigir_permiso(v_k.negocio_id, 'campanas.gestionar');
  return jsonb_build_object('estado', v_k.estado, 'zernio_broadcast_id', v_k.zernio_broadcast_id);
end;
$$;

-- El servidor guarda el resultado del envío o los totales que reporta Zernio.
-- p_datos: { broadcast, estado, enviados, entregados, leidos, fallidos, error } (solo lo que se sepa)
create or replace function privado.zernio_campana_resultado(p_campana bigint, p_datos jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_k public.campanas%rowtype;
begin
  update public.campanas k
     set zernio_broadcast_id = coalesce(nullif(p_datos ->> 'broadcast', ''), k.zernio_broadcast_id),
         estado     = coalesce(nullif(p_datos ->> 'estado', ''), k.estado),
         enviados   = coalesce((p_datos ->> 'enviados')::integer, k.enviados),
         entregados = coalesce((p_datos ->> 'entregados')::integer, k.entregados),
         leidos     = coalesce((p_datos ->> 'leidos')::integer, k.leidos),
         fallidos   = coalesce((p_datos ->> 'fallidos')::integer, k.fallidos),
         error      = case when p_datos ? 'error' then left(nullif(p_datos ->> 'error', ''), 500) else k.error end
   where k.id = p_campana
   returning * into v_k;
  return to_jsonb(v_k);
end;
$$;


-- ============================================================
--  K) RECORDATORIOS DE SEGUIMIENTO (cada hora)
-- ============================================================
--  • Oportunidades: el día que vence la próxima acción (y cada día mientras siga
--    vencida), un aviso a quien la tiene.
--  • Conversaciones: si el cliente lleva más horas sin respuesta que las que
--    eligió el negocio, un aviso a su agente (o a quienes ven todo).
create or replace function privado.enviar_recordatorios()
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_total integer := 0;
  v_o     record;
  v_c     record;
begin
  for v_o in
    select o.id, o.negocio_id, o.agente_id, o.titulo, o.proxima_accion, o.fecha_proxima_accion,
           (now() at time zone 'UTC')::date as hoy
    from public.oportunidades o
    left join public.ajustes_atencion a on a.negocio_id = o.negocio_id
    where o.etapa not in ('ganada', 'perdida')
      and coalesce(a.recordar_oportunidades, true)
      and o.fecha_proxima_accion <= (now() at time zone 'UTC')::date
      and o.recordado_el is distinct from (now() at time zone 'UTC')::date
    for update of o
  loop
    perform privado.avisar(
      v_o.agente_id, v_o.negocio_id,
      case when v_o.fecha_proxima_accion < v_o.hoy then 'Seguimiento vencido: ' else 'Seguimiento para hoy: ' end || v_o.titulo,
      v_o.proxima_accion, '/oportunidades'
    );
    update public.oportunidades set recordado_el = v_o.hoy where id = v_o.id;
    v_total := v_total + 1;
  end loop;

  for v_c in
    select c.id, c.negocio_id, c.agente_id, a.horas_sin_respuesta, k.nombre as contacto
    from public.conversaciones c
    join public.ajustes_atencion a on a.negocio_id = c.negocio_id and a.horas_sin_respuesta > 0
    join public.contactos k on k.id = c.contacto_id
    where c.estado = 'abierta'
      and c.ultimo_entrante_en is not null
      and c.ultimo_entrante_en >= c.ultimo_mensaje_en
      and c.ultimo_entrante_en < now() - make_interval(hours => a.horas_sin_respuesta)
      and (c.recordada_en is null or c.recordada_en < c.ultimo_entrante_en)
    for update of c
  loop
    if v_c.agente_id is not null and privado.es_miembro_activo(v_c.negocio_id, v_c.agente_id) then
      perform privado.avisar(v_c.agente_id, v_c.negocio_id, v_c.contacto || ' espera tu respuesta',
        'Lleva más de ' || v_c.horas_sin_respuesta || ' horas sin respuesta.', '/conversaciones/' || v_c.id);
    else
      perform privado.avisar_con_permiso(v_c.negocio_id, 'conversaciones.todas', v_c.contacto || ' espera una respuesta',
        'Lleva más de ' || v_c.horas_sin_respuesta || ' horas sin respuesta.', '/conversaciones/' || v_c.id);
    end if;
    update public.conversaciones set recordada_en = now() where id = v_c.id;
    v_total := v_total + 1;
  end loop;

  return v_total;
end;
$$;

do $$
begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'recordatorios';
  perform cron.schedule('recordatorios', '5 * * * *', 'select privado.enviar_recordatorios()');
end;
$$;


-- ============================================================
--  L) ATAJOS PÚBLICOS Y PERMISOS DE EJECUCIÓN
-- ============================================================
create or replace function public.etiquetar_conversacion(p_conversacion bigint, p_etiqueta bigint, p_poner boolean)
returns void language sql security invoker set search_path = ''
as $$ select privado.etiquetar_conversacion(p_conversacion, p_etiqueta, p_poner) $$;

create or replace function public.unir_contactos(p_principal bigint, p_duplicado bigint)
returns void language sql security invoker set search_path = ''
as $$ select privado.unir_contactos(p_principal, p_duplicado) $$;

create or replace function public.crear_campana(p_negocio uuid, p_nombre text, p_plantilla bigint, p_variables text[], p_etiqueta bigint default null)
returns jsonb language sql security invoker set search_path = ''
as $$ select privado.crear_campana(p_negocio, p_nombre, p_plantilla, p_variables, p_etiqueta) $$;

create or replace function public.campana_para_enviar(p_campana bigint)
returns jsonb language sql security invoker set search_path = ''
as $$ select privado.campana_para_enviar(p_campana) $$;

create or replace function public.campana_para_actualizar(p_campana bigint)
returns jsonb language sql security invoker set search_path = ''
as $$ select privado.campana_para_actualizar(p_campana) $$;

create or replace function public.canales_para_plantillas(p_negocio uuid)
returns jsonb language sql security invoker set search_path = ''
as $$ select privado.canales_para_plantillas(p_negocio) $$;

create or replace function public.en_horario(p_negocio uuid)
returns boolean language sql security invoker set search_path = ''
as $$ select case when privado.es_miembro(p_negocio) then privado.en_horario(p_negocio) end $$;

-- Solo el servidor
create or replace function public.zernio_guardar_plantillas(p_canal bigint, p_plantillas jsonb)
returns integer language sql security invoker set search_path = ''
as $$ select privado.zernio_guardar_plantillas(p_canal, p_plantillas) $$;

create or replace function public.zernio_campana_resultado(p_campana bigint, p_datos jsonb)
returns jsonb language sql security invoker set search_path = ''
as $$ select privado.zernio_campana_resultado(p_campana, p_datos) $$;

create or replace function public.zernio_ia_traspaso(p_conversacion bigint)
returns void language sql security invoker set search_path = ''
as $$ select privado.zernio_ia_traspaso(p_conversacion) $$;

create or replace function public.zernio_recordatorios()
returns integer language sql security invoker set search_path = ''
as $$ select privado.enviar_recordatorios() $$;

-- Las funciones nuevas nacen abiertas a todos: se cierran y se abre solo lo necesario.
revoke execute on function
  privado.en_horario(uuid), privado.siguiente_agente(uuid), privado.etiquetar_conversacion(bigint, bigint, boolean),
  privado.texto_de_plantilla(text, text[]), privado.plantillas_de_demo(), privado.zernio_guardar_plantillas(bigint, jsonb),
  privado.canales_para_plantillas(uuid), privado.preparar_envio(bigint, text, uuid, jsonb, bigint, text[]),
  privado.zernio_ia_traspaso(bigint), privado.unir_contactos(bigint, bigint),
  privado.crear_campana(uuid, text, bigint, text[], bigint), privado.campana_para_enviar(bigint),
  privado.campana_para_actualizar(bigint), privado.zernio_campana_resultado(bigint, jsonb), privado.enviar_recordatorios()
from public, anon, authenticated;

grant execute on function
  privado.en_horario(uuid), privado.etiquetar_conversacion(bigint, bigint, boolean),
  privado.canales_para_plantillas(uuid), privado.preparar_envio(bigint, text, uuid, jsonb, bigint, text[]),
  privado.unir_contactos(bigint, bigint), privado.crear_campana(uuid, text, bigint, text[], bigint),
  privado.campana_para_enviar(bigint), privado.campana_para_actualizar(bigint)
to authenticated;

revoke execute on function
  public.etiquetar_conversacion(bigint, bigint, boolean), public.unir_contactos(bigint, bigint),
  public.crear_campana(uuid, text, bigint, text[], bigint), public.campana_para_enviar(bigint),
  public.campana_para_actualizar(bigint), public.canales_para_plantillas(uuid), public.en_horario(uuid),
  public.preparar_envio(bigint, text, uuid, jsonb, bigint, text[])
from public, anon;
grant execute on function
  public.etiquetar_conversacion(bigint, bigint, boolean), public.unir_contactos(bigint, bigint),
  public.crear_campana(uuid, text, bigint, text[], bigint), public.campana_para_enviar(bigint),
  public.campana_para_actualizar(bigint), public.canales_para_plantillas(uuid), public.en_horario(uuid),
  public.preparar_envio(bigint, text, uuid, jsonb, bigint, text[])
to authenticated;

revoke execute on function
  public.zernio_guardar_plantillas(bigint, jsonb), public.zernio_campana_resultado(bigint, jsonb),
  public.zernio_ia_traspaso(bigint), public.zernio_recordatorios()
from public, anon, authenticated;

grant execute on all functions in schema privado to service_role;
grant execute on function
  public.zernio_guardar_plantillas(bigint, jsonb), public.zernio_campana_resultado(bigint, jsonb),
  public.zernio_ia_traspaso(bigint), public.zernio_recordatorios()
to service_role;

-- Tablas nuevas: acceso para el servidor
grant select, insert, update, delete on
  public.ajustes_atencion, public.etiquetas, public.conversacion_etiquetas,
  public.plantillas_whatsapp, public.campanas, public.campana_destinatarios
to service_role;
