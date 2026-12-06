-- ============================================================
--  Tratto · Más canales: Telegram, X (Twitter), TikTok y Bluesky
-- ============================================================
--  Zernio entrega los mensajes directos de estos canales con los mismos
--  eventos y rutas que WhatsApp, Instagram y Facebook. Los identificadores
--  son los de la documentación de Zernio: telegram, twitter, tiktok, bluesky.
--
--  Reglas de cada canal nuevo (según la documentación de Zernio):
--   • Telegram, X y Bluesky: sin ventana de tiempo para responder.
--   • TikTok: solo se puede responder, hasta 10 mensajes dentro de las
--     48 horas siguientes al último mensaje del cliente.
-- ============================================================

-- ------------------------------------------------------------
-- 1) Las tablas aceptan los canales nuevos
-- ------------------------------------------------------------
alter table public.canales drop constraint canales_plataforma_check;
alter table public.canales add constraint canales_plataforma_check
  check (plataforma in ('whatsapp', 'instagram', 'facebook', 'telegram', 'twitter', 'tiktok', 'bluesky'));

alter table public.contacto_identidades drop constraint contacto_identidades_plataforma_check;
alter table public.contacto_identidades add constraint contacto_identidades_plataforma_check
  check (plataforma in ('whatsapp', 'instagram', 'facebook', 'telegram', 'twitter', 'tiktok', 'bluesky'));

alter table public.conversaciones drop constraint conversaciones_plataforma_check;
alter table public.conversaciones add constraint conversaciones_plataforma_check
  check (plataforma in ('whatsapp', 'instagram', 'facebook', 'telegram', 'twitter', 'tiktok', 'bluesky'));

-- ------------------------------------------------------------
-- 2) Funciones que validaban la lista de canales (misma lógica, lista ampliada)
-- ------------------------------------------------------------
create or replace function privado.asegurar_conversacion(
  p_negocio uuid, p_cuenta text, p_plataforma text, p_cuenta_nombre text,
  p_conversacion text, p_participante text, p_nombre text, p_usuario text, p_telefono text,
  out o_id bigint, out o_creada boolean
)
language plpgsql security definer set search_path = ''
as $$
declare
  v_canal    public.canales%rowtype;
  v_contacto bigint;
  v_nombre   text;
  v_telefono text;
begin
  if p_negocio is null or coalesce(p_cuenta, '') = '' or coalesce(p_conversacion, '') = '' then
    raise exception 'Faltan datos del evento (negocio, cuenta o conversación).';
  end if;
  if p_plataforma not in ('whatsapp', 'instagram', 'facebook', 'telegram', 'twitter', 'tiktok', 'bluesky') then
    raise exception 'Plataforma no incluida en esta versión: %', p_plataforma;
  end if;

  -- Un solo proceso a la vez por conversación (dos eventos pueden llegar juntos)
  perform pg_advisory_xact_lock(hashtextextended(p_cuenta || '|' || p_conversacion, 0));

  -- Canal
  select * into v_canal from public.canales c where c.zernio_account_id = p_cuenta;
  if not found then
    insert into public.canales (negocio_id, zernio_account_id, plataforma, nombre)
    values (p_negocio, p_cuenta, p_plataforma, left(coalesce(nullif(trim(p_cuenta_nombre), ''), initcap(p_plataforma)), 200))
    on conflict (zernio_account_id) do nothing;
    select * into v_canal from public.canales c where c.zernio_account_id = p_cuenta;
  end if;
  if v_canal.negocio_id <> p_negocio then
    raise exception 'La cuenta % pertenece a otro negocio.', p_cuenta;
  end if;

  v_telefono := case
    when nullif(trim(coalesce(p_telefono, '')), '') is not null then trim(p_telefono)
    when p_plataforma = 'whatsapp' and p_participante ~ '^[0-9]{6,15}$' then '+' || p_participante
  end;

  -- ¿Ya existe la conversación?
  select c.id, c.contacto_id into o_id, v_contacto
  from public.conversaciones c
  where c.canal_id = v_canal.id and c.zernio_conversation_id = p_conversacion;

  if found then
    o_creada := false;
    -- Completa lo que ahora sí se sabe del contacto
    if coalesce(p_participante, '') <> '' then
      insert into public.contacto_identidades (negocio_id, contacto_id, plataforma, id_en_plataforma, usuario)
      values (p_negocio, v_contacto, p_plataforma, p_participante, nullif(trim(coalesce(p_usuario, '')), ''))
      on conflict (negocio_id, plataforma, id_en_plataforma) do nothing;
    end if;
    if nullif(trim(coalesce(p_nombre, '')), '') is not null then
      update public.contactos set nombre = left(trim(p_nombre), 200)
       where id = v_contacto and nombre = 'Contacto sin nombre';
    end if;
    return;
  end if;

  -- Contacto: el mismo cliente por el mismo canal es siempre el mismo contacto
  if coalesce(p_participante, '') <> '' then
    perform pg_advisory_xact_lock(hashtextextended(p_negocio::text || '|' || p_plataforma || '|' || p_participante, 0));
    select i.contacto_id into v_contacto
    from public.contacto_identidades i
    where i.negocio_id = p_negocio and i.plataforma = p_plataforma and i.id_en_plataforma = p_participante;
  else
    v_contacto := null;
  end if;

  if v_contacto is null then
    v_nombre := coalesce(
      nullif(trim(coalesce(p_nombre, '')), ''), nullif(trim(coalesce(p_usuario, '')), ''), v_telefono, 'Contacto sin nombre'
    );
    insert into public.contactos (negocio_id, nombre, telefono)
    values (p_negocio, left(v_nombre, 200), left(v_telefono, 40))
    returning id into v_contacto;

    if coalesce(p_participante, '') <> '' then
      insert into public.contacto_identidades (negocio_id, contacto_id, plataforma, id_en_plataforma, usuario)
      values (p_negocio, v_contacto, p_plataforma, p_participante, nullif(trim(coalesce(p_usuario, '')), ''));
    end if;
  end if;

  -- Conversación nueva: abierta y sin asignar
  insert into public.conversaciones (negocio_id, canal_id, plataforma, zernio_conversation_id, contacto_id)
  values (p_negocio, v_canal.id, p_plataforma, p_conversacion, v_contacto)
  returning id into o_id;
  o_creada := true;
end;
$$;

create or replace function privado.zernio_cuenta_estado(
  p_negocio uuid, p_cuenta text, p_plataforma text, p_nombre text, p_conectada boolean
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_estado   text := case when p_conectada then 'conectado' else 'desconectado' end;
  v_anterior text;
  v_nombre   text := left(coalesce(nullif(trim(coalesce(p_nombre, '')), ''), initcap(coalesce(p_plataforma, 'canal'))), 200);
begin
  if p_negocio is null or coalesce(p_cuenta, '') = '' then
    return;
  end if;

  select c.estado into v_anterior from public.canales c
  where c.zernio_account_id = p_cuenta and c.negocio_id = p_negocio
  for update;

  if not found then
    -- Solo se guardan las plataformas de esta versión
    if p_plataforma not in ('whatsapp', 'instagram', 'facebook', 'telegram', 'twitter', 'tiktok', 'bluesky') then
      return;
    end if;
    insert into public.canales (negocio_id, zernio_account_id, plataforma, nombre, estado)
    values (p_negocio, p_cuenta, p_plataforma, v_nombre, v_estado)
    on conflict (zernio_account_id) do nothing;
    v_anterior := 'conectado';
  else
    update public.canales c
       set estado = v_estado,
           nombre = case when nullif(trim(coalesce(p_nombre, '')), '') is null then c.nombre else v_nombre end,
           actualizado_en = now()
     where c.zernio_account_id = p_cuenta and c.negocio_id = p_negocio;
  end if;

  if v_estado = 'desconectado' and v_anterior = 'conectado' then
    perform privado.avisar_con_permiso(
      p_negocio, 'canales.ver', 'Un canal se desconectó',
      v_nombre || ' dejó de estar conectado en Zernio. Vuelve a conectarlo para seguir recibiendo mensajes.', '/canales'
    );
  end if;
end;
$$;

-- ------------------------------------------------------------
-- 3) Ventana para responder: se agrega la regla de TikTok
-- ------------------------------------------------------------
create or replace function privado.exigir_ventana(p_c public.conversaciones)
returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  if p_c.plataforma = 'whatsapp'
     and (p_c.ultimo_entrante_en is null or p_c.ultimo_entrante_en < now() - interval '24 hours') then
    raise exception 'Pasaron más de 24 horas. WhatsApp solo permite plantillas aprobadas (disponible en la versión 2).'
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

-- ------------------------------------------------------------
-- 4) El modo demo trae un canal de prueba por cada red
-- ------------------------------------------------------------
create or replace function privado.activar_demo(p_negocio uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform privado.exigir_permiso(p_negocio, 'canales.ver');
  insert into public.canales (negocio_id, zernio_account_id, plataforma, nombre, es_demo)
  select p_negocio, 'demo-' || d.plataforma || '-' || p_negocio, d.plataforma, d.nombre, true
  from (values
    ('whatsapp', 'WhatsApp (demo)'),
    ('instagram', 'Instagram (demo)'),
    ('facebook', 'Facebook (demo)'),
    ('telegram', 'Telegram (demo)'),
    ('twitter', 'X (demo)'),
    ('tiktok', 'TikTok (demo)'),
    ('bluesky', 'Bluesky (demo)')
  ) as d (plataforma, nombre)
  on conflict (zernio_account_id) do nothing;
end;
$$;

-- Los permisos de estas funciones no cambian: se reemplazaron con
-- "create or replace", que conserva los que ya tenían.
