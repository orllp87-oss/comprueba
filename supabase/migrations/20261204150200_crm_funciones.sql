-- ============================================================
--  Trattovia (CRM omnicanal) · Funciones
-- ============================================================
--  Toda la lógica vive en el esquema `privado` (no se expone en la API).
--  Al final, cada función tiene un "atajo" en `public`:
--    • Las de la app (bandeja, reportes, guía, demo) las puede llamar un usuario
--      con sesión; cada una valida sus permisos.
--    • Las de Zernio (zernio_*) SOLO las puede llamar el servidor (service_role):
--      las usan las funciones zernio-webhook, zernio-enviar y zernio-respaldo.
--
--  Índice:
--    1) Ayudantes            5) Bandeja (tomar, asignar, cerrar, leer)
--    2) Avisos (campana)     6) Envío de mensajes
--    3) Entrada desde Zernio 7) Reportes y guía de inicio
--    4) Eventos de Zernio    8) Modo demo   9) Equipo   10) Respaldo   11) Atajos y permisos
-- ============================================================


-- ============================================================
--  1) AYUDANTES
-- ============================================================

-- ¿Esta persona es miembro activo del negocio?
create or replace function privado.es_miembro_activo(p_negocio uuid, p_usuario uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.miembros m
    where m.negocio_id = p_negocio and m.usuario_id = p_usuario and m.activo
  )
$$;

-- Texto corto para la lista de la bandeja. Si el mensaje no tiene texto,
-- describe el adjunto ("Foto", "Sticker", "Reaccionó con 👍"...).
create or replace function privado.vista_previa(p_texto text, p_adjuntos jsonb)
returns text
language sql immutable set search_path = ''
as $$
  select left(
    case
      when nullif(trim(coalesce(p_texto, '')), '') is not null then regexp_replace(trim(p_texto), '\s+', ' ', 'g')
      when jsonb_array_length(coalesce(p_adjuntos, '[]'::jsonb)) = 0 then 'Mensaje sin texto'
      else case p_adjuntos -> 0 ->> 'tipo'
        when 'image'    then 'Foto'
        when 'video'    then 'Video'
        when 'audio'    then 'Audio'
        when 'file'     then 'Documento'
        when 'sticker'  then 'Sticker'
        when 'reaction' then 'Reaccionó con ' || coalesce(nullif(p_adjuntos -> 0 ->> 'emoji', ''), 'un emoji')
        else 'Adjunto'
      end
    end, 200)
$$;

-- ¿La persona actual puede ver esta conversación? (misma regla que el RLS)
create or replace function privado.puede_ver_conversacion(p_negocio uuid, p_agente uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select privado.tiene_permiso(p_negocio, 'conversaciones.todas')
      or (privado.tiene_permiso(p_negocio, 'conversaciones.ver')
          and (p_agente is null or p_agente = (select auth.uid())))
$$;

-- Orden de los estados de un mensaje saliente (para no retroceder nunca).
create or replace function privado.orden_estado(p_estado text)
returns integer
language sql immutable set search_path = ''
as $$
  select case p_estado
    when 'fallo' then -1 when 'enviando' then 0 when 'enviado' then 1
    when 'entregado' then 2 when 'leido' then 3 else 0 end
$$;


-- ============================================================
--  2) AVISOS (campana)
-- ============================================================
--  Igual que privado.notificar(), pero no repite un aviso si la persona
--  todavía tiene sin leer uno igual (mismo título y mismo enlace). Así una
--  conversación con muchos mensajes no llena la campana.

create or replace function privado.avisar(
  p_usuario uuid, p_negocio uuid, p_titulo text, p_mensaje text default null, p_enlace text default null
)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if p_usuario is null or not privado.es_miembro_activo(p_negocio, p_usuario) then
    return;
  end if;
  if exists (
    select 1 from public.notificaciones n
    where n.usuario_id = p_usuario and not n.leida
      and n.titulo = left(p_titulo, 200) and n.enlace is not distinct from p_enlace
  ) then
    return;
  end if;
  perform privado.notificar(p_usuario, p_negocio, p_titulo, p_mensaje, p_enlace);
end;
$$;

-- Avisa a todas las personas activas del negocio que tengan un permiso.
create or replace function privado.avisar_con_permiso(
  p_negocio uuid, p_permiso text, p_titulo text, p_mensaje text default null, p_enlace text default null
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_usuario uuid;
begin
  for v_usuario in
    select distinct m.usuario_id
    from public.miembros m
    join public.permisos_rol p on p.rol = m.rol
    where m.negocio_id = p_negocio and m.activo and p.permiso = p_permiso
  loop
    perform privado.avisar(v_usuario, p_negocio, p_titulo, p_mensaje, p_enlace);
  end loop;
end;
$$;


-- ============================================================
--  3) ENTRADA DESDE ZERNIO
-- ============================================================

-- A qué negocio pertenece un evento: por el externalId del perfil de Zernio
-- (que es el id del negocio) o, si no viene, por la cuenta ya conocida.
create or replace function privado.zernio_resolver_negocio(p_external_id text, p_cuenta text)
returns uuid
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_negocio uuid;
begin
  if p_external_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select n.id into v_negocio from public.negocios n where n.id = p_external_id::uuid;
  end if;
  if v_negocio is null and p_cuenta is not null then
    select c.negocio_id into v_negocio from public.canales c where c.zernio_account_id = p_cuenta;
  end if;
  return v_negocio;
end;
$$;

-- Busca o crea el canal, el contacto y la conversación.
-- "Mensaje que llega antes que su conversación": aquí se crea al vuelo.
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
  if p_plataforma not in ('whatsapp', 'instagram', 'facebook') then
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

-- Mensaje del cliente (evento message.received, respaldo o modo demo).
-- Datos (jsonb): negocio, cuenta, plataforma, cuenta_nombre, conversacion, mensaje_id,
--   participante_id, participante_nombre, participante_usuario, telefono, texto,
--   adjuntos, fecha, silencioso (no suma no leídos ni avisa: historial antiguo),
--   reaccion (true = es una reacción: no abre la ventana de 24 horas).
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
                                   then null else c.agente_id end
   where c.id = v_conv
   returning * into v_c;

  -- Avisos en la campana
  if not v_silencioso then
    select k.nombre into v_contacto from public.contactos k where k.id = v_c.contacto_id;
    v_enlace := '/conversaciones/' || v_conv;
    if v_creada then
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

-- Mensaje del negocio visto desde Zernio: eventos message.sent, message.delivered,
-- message.read y message.failed, y el respaldo.
-- Busca el mensaje por su id de plataforma; si todavía no lo conocemos, lo empareja con
-- el que el CRM está enviando (mismo texto, "enviando"); si tampoco, fue enviado fuera
-- del CRM y se guarda. Después aplica el estado, que nunca retrocede.
-- Datos (jsonb): los de zernio_mensaje_entrante + estado (enviado|entregado|leido|fallo) y error.
create or replace function privado.zernio_mensaje_saliente(p jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_negocio  uuid := (p ->> 'negocio')::uuid;
  v_conv     bigint;
  v_creada   boolean;
  v_id_plat  text := nullif(p ->> 'mensaje_id', '');
  v_texto    text := nullif(left(p ->> 'texto', 10000), '');
  v_adjuntos jsonb := coalesce(p -> 'adjuntos', '[]'::jsonb);
  v_fecha    timestamptz := coalesce((p ->> 'fecha')::timestamptz, now());
  v_estado   text := coalesce(p ->> 'estado', 'enviado');
  v_error    text := nullif(left(p ->> 'error', 500), '');
  v_m        public.mensajes%rowtype;
  v_nuevo    boolean := false;
  v_final    text;
begin
  if v_estado not in ('enviado', 'entregado', 'leido', 'fallo') then
    raise exception 'Estado no válido: %', v_estado;
  end if;
  if jsonb_typeof(v_adjuntos) <> 'array' then
    v_adjuntos := '[]'::jsonb;
  end if;

  select o_id, o_creada into v_conv, v_creada
  from privado.asegurar_conversacion(
    v_negocio, p ->> 'cuenta', p ->> 'plataforma', p ->> 'cuenta_nombre', p ->> 'conversacion',
    p ->> 'participante_id', p ->> 'participante_nombre', p ->> 'participante_usuario', p ->> 'telefono'
  );

  -- 1) ¿Ya lo tenemos por su id de plataforma?
  if v_id_plat is not null then
    select * into v_m from public.mensajes m
    where m.conversacion_id = v_conv and m.zernio_message_id = v_id_plat
    for update;
  end if;

  -- 2) ¿Es el que el CRM está enviando ahora mismo? (el aviso llegó antes que la respuesta del envío)
  if v_m.id is null and v_texto is not null then
    select * into v_m from public.mensajes m
    where m.conversacion_id = v_conv and m.direccion = 'saliente'
      and m.zernio_message_id is null and m.estado = 'enviando' and m.texto = v_texto
    order by m.creado_en
    limit 1
    for update;
    if v_m.id is not null and v_id_plat is not null then
      update public.mensajes set zernio_message_id = v_id_plat where id = v_m.id;
    end if;
  end if;

  -- 3) Se envió fuera del CRM (por ejemplo, desde el celular del negocio): se guarda
  if v_m.id is null then
    insert into public.mensajes (negocio_id, conversacion_id, zernio_message_id, direccion, texto, adjuntos, estado, error, creado_en)
    values (v_negocio, v_conv, v_id_plat, 'saliente', v_texto, v_adjuntos, v_estado, case when v_estado = 'fallo' then v_error end, v_fecha)
    returning * into v_m;
    v_nuevo := true;

    update public.conversaciones c
       set ultimo_texto      = case when c.ultimo_mensaje_en is null or v_fecha >= c.ultimo_mensaje_en
                                    then privado.vista_previa(v_texto, v_adjuntos) else c.ultimo_texto end,
           ultimo_mensaje_en = greatest(coalesce(c.ultimo_mensaje_en, v_fecha), v_fecha)
     where c.id = v_conv;
    return jsonb_build_object('nuevo', true, 'conversacion_id', v_conv, 'mensaje_id', v_m.id, 'estado', v_estado);
  end if;

  -- 4) Aplicar el estado nuevo sin retroceder
  v_final := v_m.estado;
  if v_estado = 'fallo' then
    -- Solo falla lo que todavía no se había entregado
    if v_m.estado in ('enviando', 'enviado') then
      v_final := 'fallo';
    end if;
  elsif privado.orden_estado(v_estado) > privado.orden_estado(v_m.estado) then
    v_final := v_estado;
  end if;

  if v_final <> v_m.estado then
    update public.mensajes
       set estado = v_final, error = case when v_final = 'fallo' then coalesce(v_error, 'La plataforma no pudo entregar el mensaje.') end
     where id = v_m.id;
    if v_final = 'fallo' and v_m.autor_id is not null then
      perform privado.avisar(
        v_m.autor_id, v_negocio, 'No se pudo enviar tu mensaje',
        coalesce(v_error, 'La plataforma no pudo entregar el mensaje.'), '/conversaciones/' || v_conv
      );
    end if;
  end if;

  return jsonb_build_object('nuevo', v_nuevo, 'conversacion_id', v_conv, 'mensaje_id', v_m.id, 'estado', v_final);
end;
$$;

-- Evento conversation.started: crea la conversación (si no existe) y avisa.
create or replace function privado.zernio_conversacion_iniciada(p jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_negocio uuid := (p ->> 'negocio')::uuid;
  v_conv    bigint;
  v_creada  boolean;
  v_nombre  text;
begin
  select o_id, o_creada into v_conv, v_creada
  from privado.asegurar_conversacion(
    v_negocio, p ->> 'cuenta', p ->> 'plataforma', p ->> 'cuenta_nombre', p ->> 'conversacion',
    p ->> 'participante_id', p ->> 'participante_nombre', p ->> 'participante_usuario', p ->> 'telefono'
  );
  if v_creada then
    select k.nombre into v_nombre
    from public.conversaciones c join public.contactos k on k.id = c.contacto_id
    where c.id = v_conv;
    perform privado.avisar_con_permiso(
      v_negocio, 'conversaciones.ver', 'Conversación nueva sin asignar', v_nombre, '/conversaciones/' || v_conv
    );
  end if;
  return jsonb_build_object('conversacion_id', v_conv, 'creada', v_creada);
end;
$$;

-- Guarda o actualiza una cuenta de Zernio como canal. Si pasa a "desconectado", avisa al Dueño.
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
    if p_plataforma not in ('whatsapp', 'instagram', 'facebook') then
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

-- El respaldo avisa al Dueño cuando Zernio no pudo consultar una cuenta.
create or replace function privado.zernio_avisar_cuenta_con_falla(p_negocio uuid, p_cuenta text, p_detalle text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_nombre text;
begin
  select c.nombre into v_nombre from public.canales c where c.zernio_account_id = p_cuenta and c.negocio_id = p_negocio;
  perform privado.avisar_con_permiso(
    p_negocio, 'canales.ver', 'Zernio no pudo revisar un canal',
    coalesce(v_nombre, 'Una cuenta') || ': ' || coalesce(nullif(left(p_detalle, 300), ''), 'sin detalle') || '. Revisa el canal en Zernio.',
    '/canales'
  );
end;
$$;

-- Guarda lo que el respaldo necesita recordar de cada negocio.
create or replace function privado.zernio_guardar_integracion(p_negocio uuid, p_datos jsonb)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.integracion_zernio (negocio_id) values (p_negocio) on conflict (negocio_id) do nothing;
  update public.integracion_zernio i
     set zernio_profile_id        = coalesce(p_datos ->> 'zernio_profile_id', i.zernio_profile_id),
         llave_verificada_en      = case when p_datos ? 'llave_verificada' then now() else i.llave_verificada_en end,
         sincronizado_hasta       = coalesce(p_datos ->> 'sincronizado_hasta', i.sincronizado_hasta),
         ultima_sincronizacion_en = case when p_datos ? 'sincronizado' then now() else i.ultima_sincronizacion_en end,
         ultimo_error             = case when p_datos ? 'ultimo_error' then left(p_datos ->> 'ultimo_error', 500) else i.ultimo_error end
   where i.negocio_id = p_negocio;
end;
$$;

-- Negocios que ya tienen perfil en Zernio (los recorre el respaldo).
create or replace function privado.zernio_negocios_conectados()
returns table (negocio_id uuid, zernio_profile_id text, sincronizado_hasta text)
language sql stable security definer set search_path = ''
as $$
  select i.negocio_id, i.zernio_profile_id, i.sincronizado_hasta
  from public.integracion_zernio i
  where i.zernio_profile_id is not null
$$;


-- ============================================================
--  4) EVENTOS DE ZERNIO (para no procesar dos veces el mismo)
-- ============================================================

-- Guarda el evento. Devuelve true si es nuevo, false si ya se había recibido.
create or replace function privado.zernio_registrar_evento(p_id text, p_tipo text, p_negocio uuid, p_datos jsonb)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_filas integer;
begin
  insert into public.eventos_zernio (id_evento, tipo, negocio_id, datos)
  values (p_id, left(p_tipo, 100), p_negocio, p_datos)
  on conflict (id_evento) do nothing;
  get diagnostics v_filas = row_count;
  return v_filas > 0;
end;
$$;

-- Marca el evento como procesado (y borra su contenido) o guarda el error.
create or replace function privado.zernio_evento_procesado(p_id text, p_error text default null)
returns void
language sql security definer set search_path = ''
as $$
  update public.eventos_zernio e
     set procesado_en = case when p_error is null then now() else e.procesado_en end,
         error        = left(p_error, 1000),
         datos        = case when p_error is null then null else e.datos end
   where e.id_evento = p_id
$$;

-- Eventos que quedaron sin procesar (el respaldo los vuelve a intentar).
create or replace function privado.zernio_eventos_pendientes()
returns table (id_evento text, tipo text, datos jsonb)
language sql stable security definer set search_path = ''
as $$
  select e.id_evento, e.tipo, e.datos
  from public.eventos_zernio e
  where e.procesado_en is null and e.datos is not null
    and e.recibido_en < now() - interval '1 minute'
    and e.recibido_en > now() - interval '3 days'
  order by e.recibido_en
  limit 200
$$;


-- ============================================================
--  5) BANDEJA: tomar, asignar, cerrar, reabrir y marcar como leída
-- ============================================================

-- Personas del negocio a las que se puede asignar una conversación.
create or replace function privado.agentes_del_negocio(p_negocio uuid)
returns table (usuario_id uuid, nombre text, rol text, activo boolean)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
begin
  perform privado.exigir_permiso(p_negocio, 'conversaciones.ver');
  return query
    select m.usuario_id, privado.nombre_usuario(m.usuario_id), m.rol, m.activo
    from public.miembros m
    where m.negocio_id = p_negocio
    order by m.activo desc, privado.nombre_usuario(m.usuario_id);
end;
$$;

-- Lee la conversación y corta si la persona no la puede ver.
create or replace function privado.conversacion_con_acceso(p_conversacion bigint)
returns public.conversaciones
language plpgsql security definer set search_path = ''
as $$
declare
  v_c public.conversaciones%rowtype;
begin
  select * into v_c from public.conversaciones c where c.id = p_conversacion for update;
  if not found or not privado.puede_ver_conversacion(v_c.negocio_id, v_c.agente_id) then
    raise exception 'No tienes acceso a esta conversación.' using errcode = '42501';
  end if;
  return v_c;
end;
$$;

-- El Agente toma una conversación sin asignar.
create or replace function privado.tomar_conversacion(p_conversacion bigint)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_c  public.conversaciones%rowtype := privado.conversacion_con_acceso(p_conversacion);
  v_yo uuid := (select auth.uid());
begin
  if v_c.agente_id is not null and v_c.agente_id <> v_yo then
    raise exception 'Esta conversación ya tiene un agente asignado.';
  end if;
  update public.conversaciones set agente_id = v_yo where id = p_conversacion;
end;
$$;

-- El Dueño asigna o reasigna (p_agente vacío = dejarla sin asignar).
create or replace function privado.asignar_conversacion(p_conversacion bigint, p_agente uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_c public.conversaciones%rowtype := privado.conversacion_con_acceso(p_conversacion);
begin
  perform privado.exigir_permiso(v_c.negocio_id, 'conversaciones.todas');
  if p_agente is not null and not privado.es_miembro_activo(v_c.negocio_id, p_agente) then
    raise exception 'Esa persona no está activa en el equipo.';
  end if;
  update public.conversaciones set agente_id = p_agente where id = p_conversacion;
end;
$$;

-- Cerrar: el Dueño cualquiera; el Agente solo las suyas.
create or replace function privado.cerrar_conversacion(p_conversacion bigint)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_c  public.conversaciones%rowtype := privado.conversacion_con_acceso(p_conversacion);
  v_yo uuid := (select auth.uid());
begin
  if not privado.tiene_permiso(v_c.negocio_id, 'conversaciones.todas') and v_c.agente_id is distinct from v_yo then
    raise exception 'Solo puedes cerrar tus conversaciones. Tómala primero.' using errcode = '42501';
  end if;
  update public.conversaciones
     set estado = 'cerrada', cerrada_en = now(), no_leidos = 0
   where id = p_conversacion and estado = 'abierta';
end;
$$;

-- Reabrir: mismas reglas que cerrar.
create or replace function privado.reabrir_conversacion(p_conversacion bigint)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_c  public.conversaciones%rowtype := privado.conversacion_con_acceso(p_conversacion);
  v_yo uuid := (select auth.uid());
begin
  if not privado.tiene_permiso(v_c.negocio_id, 'conversaciones.todas') and v_c.agente_id is distinct from v_yo then
    raise exception 'Solo puedes reabrir tus conversaciones.' using errcode = '42501';
  end if;
  update public.conversaciones set estado = 'abierta', cerrada_en = null where id = p_conversacion and estado = 'cerrada';
end;
$$;

-- Al abrir una conversación se marca como leída en el CRM.
-- (La función del servidor zernio-enviar la marca también en Zernio.)
create or replace function privado.marcar_leida(p_conversacion bigint)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform privado.conversacion_con_acceso(p_conversacion);
  update public.conversaciones set no_leidos = 0 where id = p_conversacion and no_leidos > 0;
end;
$$;


-- ============================================================
--  6) ENVÍO DE MENSAJES
-- ============================================================
--  Flujo (lo dirige la función del servidor zernio-enviar):
--    1) preparar_envio()  -> valida y guarda el mensaje como "enviando"
--    2) el servidor llama a Zernio con una clave de idempotencia
--    3) zernio_confirmar_envio() o zernio_fallar_envio()
-- ------------------------------------------------------------

-- Datos que la función del servidor necesita para enviar un mensaje.
create or replace function privado.datos_de_envio(p_mensaje bigint, p_ya_existia boolean)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'mensaje', to_jsonb(m),
    'ya_existia', p_ya_existia,
    'zernio_conversation_id', c.zernio_conversation_id,
    'zernio_account_id', k.zernio_account_id,
    'plataforma', c.plataforma,
    'es_demo', k.es_demo,
    -- Instagram y Facebook: pasadas 24 horas la respuesta sale con la etiqueta HUMAN_AGENT
    'etiqueta_humana', c.plataforma in ('instagram', 'facebook')
                       and c.ultimo_entrante_en is not null
                       and c.ultimo_entrante_en < now() - interval '24 hours'
  )
  from public.mensajes m
  join public.conversaciones c on c.id = m.conversacion_id
  join public.canales k on k.id = c.canal_id
  where m.id = p_mensaje
$$;

-- Corta el envío si la plataforma ya no permite escribirle al cliente.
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
end;
$$;

-- Paso 1: valida y guarda el mensaje como "enviando".
-- p_clave es la clave única del envío: si llega dos veces, no se crea otro mensaje.
create or replace function privado.preparar_envio(p_conversacion bigint, p_texto text, p_clave uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_yo      uuid := (select auth.uid());
  v_c       public.conversaciones%rowtype := privado.conversacion_con_acceso(p_conversacion);
  v_texto   text := trim(coalesce(p_texto, ''));
  v_mensaje bigint;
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

  if char_length(v_texto) not between 1 and 4000 then
    raise exception 'Escribe un mensaje de 1 a 4000 caracteres.';
  end if;
  if v_c.estado = 'cerrada' then
    raise exception 'Esta conversación está cerrada. Reábrela para responder.';
  end if;
  perform privado.exigir_ventana(v_c);

  insert into public.mensajes (negocio_id, conversacion_id, direccion, texto, estado, autor_id, idempotency_key, intentos)
  values (v_c.negocio_id, p_conversacion, 'saliente', v_texto, 'enviando', v_yo, p_clave, 1)
  returning id into v_mensaje;

  -- Al responder una conversación sin asignar, queda asignada a quien responde
  update public.conversaciones
     set agente_id = coalesce(agente_id, v_yo),
         no_leidos = 0,
         ultimo_mensaje_en = now(),
         ultimo_texto = privado.vista_previa(v_texto, '[]'::jsonb)
   where id = p_conversacion;

  return privado.datos_de_envio(v_mensaje, false);
end;
$$;

-- Reintentar un mensaje que falló (botón "Reintentar" del chat).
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
  perform privado.exigir_ventana(v_c);

  update public.mensajes set estado = 'enviando', error = null, intentos = intentos + 1 where id = p_mensaje;
  return privado.datos_de_envio(p_mensaje, false) || jsonb_build_object('reintento', true);
end;
$$;

-- Paso 3 (bien): Zernio aceptó el mensaje. Guarda su id de plataforma.
create or replace function privado.zernio_confirmar_envio(p_mensaje bigint, p_zernio_id text, p_estado text default 'enviado')
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_m    public.mensajes%rowtype;
  v_otro public.mensajes%rowtype;
  v_id   text := nullif(p_zernio_id, '');
  v_est  text := p_estado;
begin
  select * into v_m from public.mensajes m where m.id = p_mensaje for update;
  if not found then
    raise exception 'El mensaje no existe.';
  end if;

  if v_id is not null and v_m.zernio_message_id is distinct from v_id then
    select * into v_otro from public.mensajes m
    where m.conversacion_id = v_m.conversacion_id and m.zernio_message_id = v_id and m.id <> v_m.id
    for update;
    if found then
      if v_otro.idempotency_key is null then
        -- El aviso de Zernio llegó antes y creó una fila aparte: nos quedamos con una sola
        if privado.orden_estado(v_otro.estado) > privado.orden_estado(v_est) then
          v_est := v_otro.estado;
        end if;
        delete from public.mensajes where id = v_otro.id;
      else
        -- Otro mensaje del CRM con el mismo texto tomó este id por error: se lo quitamos
        update public.mensajes set zernio_message_id = null where id = v_otro.id;
      end if;
    end if;
  end if;

  update public.mensajes m
     set zernio_message_id = coalesce(v_id, m.zernio_message_id),
         estado = case when privado.orden_estado(v_est) > privado.orden_estado(m.estado) then v_est else m.estado end,
         error = case when privado.orden_estado(v_est) > privado.orden_estado(m.estado) then null else m.error end
   where m.id = p_mensaje
   returning * into v_m;

  return to_jsonb(v_m);
end;
$$;

-- Paso 3 (mal): el mensaje no salió. Guarda el motivo y avisa a quien lo escribió.
create or replace function privado.zernio_fallar_envio(p_mensaje bigint, p_error text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_m     public.mensajes%rowtype;
  v_error text := left(coalesce(nullif(trim(coalesce(p_error, '')), ''), 'No se pudo enviar el mensaje.'), 500);
begin
  select * into v_m from public.mensajes m where m.id = p_mensaje for update;
  if not found then
    raise exception 'El mensaje no existe.';
  end if;
  -- Si mientras tanto Zernio avisó que sí salió, no lo marcamos como fallido
  if v_m.estado = 'enviando' then
    update public.mensajes set estado = 'fallo', error = v_error where id = p_mensaje returning * into v_m;
    if v_m.autor_id is not null then
      perform privado.avisar(v_m.autor_id, v_m.negocio_id, 'No se pudo enviar tu mensaje', v_error, '/conversaciones/' || v_m.conversacion_id);
    end if;
  end if;
  return to_jsonb(v_m);
end;
$$;

-- Datos para marcar la conversación como leída en Zernio (solo si la persona la puede ver).
create or replace function privado.datos_para_leer(p_conversacion bigint)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_c public.conversaciones%rowtype := privado.conversacion_con_acceso(p_conversacion);
begin
  return (
    select jsonb_build_object(
      'zernio_conversation_id', v_c.zernio_conversation_id,
      'zernio_account_id', k.zernio_account_id,
      'es_demo', k.es_demo
    )
    from public.canales k where k.id = v_c.canal_id
  );
end;
$$;


-- ============================================================
--  7) REPORTES Y GUÍA DE INICIO
-- ============================================================
--  Los 3 reportes filtran por mes. El Dueño ve todo el equipo; el Agente,
--  solo lo suyo. `p_zona` es la zona horaria del navegador (para cortar los días).

-- Primer y último instante del mes en la zona horaria pedida.
create or replace function privado.rango_del_mes(p_mes date, p_zona text, out o_desde timestamptz, out o_hasta timestamptz, out o_zona text)
language plpgsql stable set search_path = ''
as $$
begin
  o_zona := coalesce((select z.name from pg_catalog.pg_timezone_names z where z.name = p_zona), 'UTC');
  o_desde := (date_trunc('month', p_mes)::timestamp) at time zone o_zona;
  o_hasta := ((date_trunc('month', p_mes) + interval '1 month')::timestamp) at time zone o_zona;
end;
$$;

-- Reporte 1 · Conversaciones: cantidad por canal y por día, nuevas contra cerradas.
create or replace function privado.reporte_conversaciones(p_negocio uuid, p_mes date, p_zona text)
returns table (dia date, plataforma text, nuevas integer, cerradas integer)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  v_yo    uuid := (select auth.uid());
  v_todas boolean := privado.tiene_permiso(p_negocio, 'conversaciones.todas');
  v_desde timestamptz;
  v_hasta timestamptz;
  v_zona  text;
begin
  perform privado.exigir_permiso(p_negocio, 'reportes.ver');
  select o_desde, o_hasta, o_zona into v_desde, v_hasta, v_zona from privado.rango_del_mes(p_mes, p_zona);

  return query
    with propias as (
      select c.plataforma, c.creado_en, c.cerrada_en
      from public.conversaciones c
      where c.negocio_id = p_negocio and (v_todas or c.agente_id = v_yo)
    ),
    hechos as (
      select (p.creado_en at time zone v_zona)::date as dia, p.plataforma, 1 as nuevas, 0 as cerradas
      from propias p where p.creado_en >= v_desde and p.creado_en < v_hasta
      union all
      select (p.cerrada_en at time zone v_zona)::date, p.plataforma, 0, 1
      from propias p where p.cerrada_en >= v_desde and p.cerrada_en < v_hasta
    )
    select h.dia, h.plataforma, sum(h.nuevas)::integer, sum(h.cerradas)::integer
    from hechos h
    group by h.dia, h.plataforma
    order by h.dia, h.plataforma;
end;
$$;

-- Reporte 2 · Por agente: conversaciones atendidas, tiempo promedio de primera
-- respuesta (en segundos) y mensajes enviados.
--   • Atendida = conversación donde el agente envió al menos un mensaje ese mes.
--   • Primera respuesta = tiempo entre el primer mensaje del cliente y la primera
--     respuesta escrita desde el CRM; cuenta para quien la escribió.
create or replace function privado.reporte_agentes(p_negocio uuid, p_mes date, p_zona text)
returns table (agente_id uuid, nombre text, atendidas integer, enviados integer, primera_respuesta_seg numeric)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  v_yo    uuid := (select auth.uid());
  v_todas boolean := privado.tiene_permiso(p_negocio, 'conversaciones.todas');
  v_desde timestamptz;
  v_hasta timestamptz;
  v_zona  text;
begin
  perform privado.exigir_permiso(p_negocio, 'reportes.ver');
  select o_desde, o_hasta, o_zona into v_desde, v_hasta, v_zona from privado.rango_del_mes(p_mes, p_zona);

  return query
    with enviados as (
      select m.autor_id, count(*) as enviados, count(distinct m.conversacion_id) as atendidas
      from public.mensajes m
      where m.negocio_id = p_negocio and m.direccion = 'saliente' and m.autor_id is not null
        and m.estado <> 'fallo' and m.creado_en >= v_desde and m.creado_en < v_hasta
      group by m.autor_id
    ),
    primer_entrante as (
      select m.conversacion_id, min(m.creado_en) as en
      from public.mensajes m
      where m.negocio_id = p_negocio and m.direccion = 'entrante'
      group by m.conversacion_id
    ),
    primera_respuesta as (
      select distinct on (m.conversacion_id) m.conversacion_id, m.autor_id, m.creado_en - e.en as demora, m.creado_en
      from public.mensajes m
      join primer_entrante e on e.conversacion_id = m.conversacion_id
      where m.negocio_id = p_negocio and m.direccion = 'saliente' and m.autor_id is not null
        and m.estado <> 'fallo' and m.creado_en > e.en
      order by m.conversacion_id, m.creado_en
    ),
    demoras as (
      select r.autor_id, avg(extract(epoch from r.demora)) as segundos
      from primera_respuesta r
      where r.creado_en >= v_desde and r.creado_en < v_hasta
      group by r.autor_id
    )
    select m.usuario_id, privado.nombre_usuario(m.usuario_id),
           coalesce(e.atendidas, 0)::integer, coalesce(e.enviados, 0)::integer, round(d.segundos)
    from public.miembros m
    left join enviados e on e.autor_id = m.usuario_id
    left join demoras d on d.autor_id = m.usuario_id
    where m.negocio_id = p_negocio
      and (v_todas or m.usuario_id = v_yo)
      and (m.activo or e.autor_id is not null)
    order by coalesce(e.enviados, 0) desc, privado.nombre_usuario(m.usuario_id);
end;
$$;

-- Reporte 3 · Oportunidades: cantidad y monto por etapa (las creadas en el mes)
-- y las ganadas y perdidas del mes con sus motivos.
create or replace function privado.reporte_oportunidades(p_negocio uuid, p_mes date, p_zona text)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_yo    uuid := (select auth.uid());
  v_todas boolean := privado.tiene_permiso(p_negocio, 'conversaciones.todas');
  v_desde timestamptz;
  v_hasta timestamptz;
  v_zona  text;
begin
  perform privado.exigir_permiso(p_negocio, 'reportes.ver');
  select o_desde, o_hasta, o_zona into v_desde, v_hasta, v_zona from privado.rango_del_mes(p_mes, p_zona);

  return jsonb_build_object(
    'etapas', (
      select coalesce(jsonb_agg(jsonb_build_object('etapa', e.etapa, 'cantidad', e.cantidad, 'monto', e.monto) order by e.orden), '[]'::jsonb)
      from (
        select s.etapa, s.orden,
               count(o.id)::integer as cantidad,
               coalesce(sum(case when o.etapa = 'ganada' then o.monto_final else o.monto_estimado end), 0) as monto
        from (values ('nueva', 1), ('contactado', 2), ('propuesta', 3), ('ganada', 4), ('perdida', 5)) as s (etapa, orden)
        left join public.oportunidades o
          on o.etapa = s.etapa and o.negocio_id = p_negocio
         and (v_todas or o.agente_id = v_yo)
         and o.creado_en >= v_desde and o.creado_en < v_hasta
        group by s.etapa, s.orden
      ) e
    ),
    'cerradas', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', o.id, 'titulo', o.titulo, 'contacto', k.nombre, 'etapa', o.etapa,
        'monto', case when o.etapa = 'ganada' then o.monto_final else o.monto_estimado end,
        'motivo', o.motivo_perdida, 'agente', privado.nombre_usuario(o.agente_id), 'fecha', o.cerrada_en
      ) order by o.cerrada_en desc), '[]'::jsonb)
      from public.oportunidades o
      join public.contactos k on k.id = o.contacto_id
      where o.negocio_id = p_negocio and (v_todas or o.agente_id = v_yo)
        and o.etapa in ('ganada', 'perdida')
        and o.cerrada_en >= v_desde and o.cerrada_en < v_hasta
    )
  );
end;
$$;

-- Guía de inicio: qué misiones ya están hechas, según los datos reales.
-- (Los canales y mensajes de demostración no cuentan.)
create or replace function privado.datos_guia(p_negocio uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform privado.exigir_permiso(p_negocio, 'negocio.editar');
  return jsonb_build_object(
    'datos_negocio', exists (
      select 1 from public.perfiles p
      where p.id = (select auth.uid())
        and coalesce(trim(p.nombre), '') <> '' and coalesce(trim(p.telefono), '') <> ''
    ),
    'llave_zernio', exists (
      select 1 from public.integracion_zernio i where i.negocio_id = p_negocio and i.llave_verificada_en is not null
    ),
    'canal_conectado', exists (
      select 1 from public.canales c where c.negocio_id = p_negocio and not c.es_demo and c.estado = 'conectado'
    ),
    'primer_mensaje', exists (
      select 1 from public.mensajes m
      join public.conversaciones c on c.id = m.conversacion_id
      join public.canales k on k.id = c.canal_id
      where m.negocio_id = p_negocio and m.direccion = 'entrante' and not k.es_demo
    ),
    'primera_respuesta', exists (
      select 1 from public.mensajes m
      join public.conversaciones c on c.id = m.conversacion_id
      join public.canales k on k.id = c.canal_id
      where m.negocio_id = p_negocio and m.direccion = 'saliente' and m.autor_id is not null
        and m.estado in ('enviado', 'entregado', 'leido') and not k.es_demo
    ),
    'respuesta_rapida', exists (select 1 from public.respuestas_rapidas r where r.negocio_id = p_negocio),
    'oportunidad', exists (
      select 1 from public.oportunidades o where o.negocio_id = p_negocio and o.conversacion_id is not null
    )
  );
end;
$$;

-- Estado de la conexión con Zernio para la pantalla Canales.
create or replace function privado.estado_integracion(p_negocio uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform privado.exigir_permiso(p_negocio, 'canales.ver');
  return jsonb_build_object(
    'perfil_creado', exists (select 1 from public.integracion_zernio i where i.negocio_id = p_negocio and i.zernio_profile_id is not null),
    'llave_verificada_en', (select i.llave_verificada_en from public.integracion_zernio i where i.negocio_id = p_negocio),
    'ultima_sincronizacion_en', (select i.ultima_sincronizacion_en from public.integracion_zernio i where i.negocio_id = p_negocio),
    'ultimo_error', (select i.ultimo_error from public.integracion_zernio i where i.negocio_id = p_negocio),
    'ultimo_evento_en', (select max(e.recibido_en) from public.eventos_zernio e where e.negocio_id = p_negocio),
    'eventos_con_error', (
      select count(*) from public.eventos_zernio e
      where e.negocio_id = p_negocio and e.error is not null and e.recibido_en > now() - interval '24 hours'
    ),
    'hay_demo', exists (select 1 from public.canales c where c.negocio_id = p_negocio and c.es_demo)
  );
end;
$$;


-- ============================================================
--  8) MODO DEMO (simula mensajes sin Zernio)
-- ============================================================

-- Crea un canal de demostración por plataforma.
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
    ('facebook', 'Facebook (demo)')
  ) as d (plataforma, nombre)
  on conflict (zernio_account_id) do nothing;
end;
$$;

-- Simula un mensaje entrante. Sin p_conversacion elige una conversación de
-- demostración abierta o crea una con un cliente nuevo.
create or replace function privado.simular_mensaje_demo(p_negocio uuid, p_conversacion bigint default null, p_texto text default null)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_nombres text[] := array['Carla Jiménez', 'Esteban Loor', 'Daniela Cevallos', 'Mauricio Andrade', 'Fernanda Ortiz',
                            'Ricardo Zambrano', 'Gabriela Suárez', 'Pablo Intriago', 'Verónica Macías', 'Javier Proaño'];
  v_textos  text[] := array['Hola, ¿me pueden dar más información?', '¿Cuál es el precio?', '¿Tienen disponibilidad esta semana?',
                            'Quisiera hacer un pedido', '¿Hacen envíos a domicilio?', 'Gracias, quedo atento',
                            '¿Qué formas de pago aceptan?', 'Buenas tardes, vi su publicación y me interesa'];
  v_canal   public.canales%rowtype;
  v_conv    text;
  v_part    text;
  v_nombre  text;
  v_n       integer;
  v_res     jsonb;
begin
  perform privado.exigir_permiso(p_negocio, 'canales.ver');

  if p_conversacion is not null then
    select k.* into v_canal
    from public.conversaciones c join public.canales k on k.id = c.canal_id
    where c.id = p_conversacion and c.negocio_id = p_negocio and k.es_demo;
    if not found then
      raise exception 'Solo se pueden simular mensajes en conversaciones de demostración.';
    end if;
    select c.zernio_conversation_id, i.id_en_plataforma, t.nombre into v_conv, v_part, v_nombre
    from public.conversaciones c
    join public.contactos t on t.id = c.contacto_id
    left join public.contacto_identidades i on i.contacto_id = c.contacto_id and i.plataforma = c.plataforma
    where c.id = p_conversacion
    limit 1;
  else
    select * into v_canal from public.canales k
    where k.negocio_id = p_negocio and k.es_demo
    order by random() limit 1;
    if not found then
      raise exception 'Activa primero el modo demo en la pantalla Canales.';
    end if;
    v_n := 1 + floor(random() * array_length(v_nombres, 1))::integer;
    v_nombre := v_nombres[v_n];
    v_part := case when v_canal.plataforma = 'whatsapp'
                   then '5939' || lpad((floor(random() * 100000000))::bigint::text, 8, '0')
                   else 'demo-' || substr(md5(random()::text), 1, 12) end;
    v_conv := 'demo-conv-' || v_part;
  end if;

  v_res := privado.zernio_mensaje_entrante(jsonb_build_object(
    'negocio', p_negocio,
    'cuenta', v_canal.zernio_account_id,
    'plataforma', v_canal.plataforma,
    'conversacion', v_conv,
    'mensaje_id', 'demo-msg-' || gen_random_uuid(),
    'participante_id', v_part,
    'participante_nombre', v_nombre,
    'texto', coalesce(nullif(trim(coalesce(p_texto, '')), ''), v_textos[1 + floor(random() * array_length(v_textos, 1))::integer]),
    'fecha', now()
  ));
  return (v_res ->> 'conversacion_id')::bigint;
end;
$$;

-- Borra los canales de demostración con sus conversaciones y contactos de prueba.
create or replace function privado.borrar_demo(p_negocio uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_contactos bigint[];
begin
  perform privado.exigir_permiso(p_negocio, 'canales.ver');

  select coalesce(array_agg(distinct c.contacto_id), '{}') into v_contactos
  from public.conversaciones c join public.canales k on k.id = c.canal_id
  where c.negocio_id = p_negocio and k.es_demo;

  delete from public.canales k where k.negocio_id = p_negocio and k.es_demo;

  -- Los contactos que solo existían por la demostración
  delete from public.contactos t
  where t.negocio_id = p_negocio
    and t.id = any (v_contactos)
    and not exists (select 1 from public.conversaciones c where c.contacto_id = t.id);
end;
$$;

-- La función del servidor la usa para que el "cliente" de demostración conteste.
create or replace function privado.zernio_respuesta_demo(p_conversacion bigint)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_textos text[] := array['¡Perfecto, muchas gracias!', 'Listo, me sirve. ¿Cómo seguimos?', 'Entendido, lo reviso y te aviso',
                           '¡Genial! ¿Me confirmas el precio final?', 'Gracias por la respuesta tan rápida'];
  v_c      record;
begin
  select c.negocio_id, c.plataforma, c.zernio_conversation_id, k.zernio_account_id, k.es_demo,
         (select i.id_en_plataforma from public.contacto_identidades i
           where i.contacto_id = c.contacto_id and i.plataforma = c.plataforma limit 1) as participante
    into v_c
  from public.conversaciones c join public.canales k on k.id = c.canal_id
  where c.id = p_conversacion;

  if not found or not v_c.es_demo then
    return;
  end if;

  perform privado.zernio_mensaje_entrante(jsonb_build_object(
    'negocio', v_c.negocio_id, 'cuenta', v_c.zernio_account_id, 'plataforma', v_c.plataforma,
    'conversacion', v_c.zernio_conversation_id, 'mensaje_id', 'demo-msg-' || gen_random_uuid(),
    'participante_id', v_c.participante,
    'texto', v_textos[1 + floor(random() * array_length(v_textos, 1))::integer], 'fecha', now()
  ));
end;
$$;


-- ============================================================
--  9) EQUIPO: reglas propias de esta app
-- ============================================================

-- "Agente desactivado con conversaciones": pide reasignarlas antes.
create or replace function privado.antes_de_desactivar_miembro()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_total integer;
begin
  if old.activo and not new.activo then
    select count(*) into v_total
    from public.conversaciones c
    where c.negocio_id = old.negocio_id and c.agente_id = old.usuario_id and c.estado = 'abierta';
    if v_total > 0 then
      raise exception 'Esta persona tiene % conversación(es) abierta(s). Reasígnalas en la bandeja antes de desactivarla.', v_total;
    end if;
  end if;
  return new;
end;
$$;

create trigger miembros_antes_de_desactivar
  before update of activo on public.miembros
  for each row execute function privado.antes_de_desactivar_miembro();

-- Oportunidades: revisa que todo sea del mismo negocio y anota la fecha de cierre.
create or replace function privado.validar_oportunidad()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.contactos k where k.id = new.contacto_id and k.negocio_id = new.negocio_id) then
    raise exception 'El contacto no pertenece a este negocio.';
  end if;
  if new.conversacion_id is not null and not exists (
    select 1 from public.conversaciones c
    where c.id = new.conversacion_id and c.negocio_id = new.negocio_id and c.contacto_id = new.contacto_id
  ) then
    raise exception 'La conversación no corresponde a ese contacto.';
  end if;
  if (tg_op = 'INSERT' or new.agente_id is distinct from old.agente_id)
     and not privado.es_miembro_activo(new.negocio_id, new.agente_id) then
    raise exception 'El agente de la oportunidad debe ser una persona activa del equipo.';
  end if;

  -- Fecha en que pasó a Ganada o Perdida (para el reporte del mes)
  if new.etapa in ('ganada', 'perdida') then
    if tg_op = 'INSERT' or old.etapa is distinct from new.etapa then
      new.cerrada_en := now();
    end if;
  else
    new.cerrada_en := null;
  end if;
  return new;
end;
$$;

create trigger oportunidades_validar
  before insert or update on public.oportunidades
  for each row execute function privado.validar_oportunidad();


-- ============================================================
--  10) RESPALDO CADA 15 MINUTOS
-- ============================================================
--  La base de datos llama a la función del servidor `zernio-respaldo` cada 15
--  minutos (extensiones pg_cron y pg_net). Para activarlo en tu proyecto guarda
--  estos dos datos una sola vez (README -> "Respaldo cada 15 minutos"):
--    select vault.create_secret('https://TU-PROYECTO.supabase.co/functions/v1/zernio-respaldo', 'respaldo_url');
--    select vault.create_secret('el mismo valor del secret CRON_SECRET', 'respaldo_secreto');
--  Si faltan, el respaldo simplemente no se ejecuta.
-- ------------------------------------------------------------
create extension if not exists pg_net;
create extension if not exists pg_cron;

create or replace function privado.llamar_respaldo()
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_url     text;
  v_secreto text;
begin
  select s.decrypted_secret into v_url from vault.decrypted_secrets s where s.name = 'respaldo_url';
  select s.decrypted_secret into v_secreto from vault.decrypted_secrets s where s.name = 'respaldo_secreto';
  if coalesce(v_url, '') = '' or coalesce(v_secreto, '') = '' then
    return;
  end if;
  perform net.http_post(
    url := v_url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', v_secreto),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
end;
$$;

do $$
begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'zernio-respaldo';
  perform cron.schedule('zernio-respaldo', '*/15 * * * *', 'select privado.llamar_respaldo()');
end;
$$;


-- ============================================================
--  11) ATAJOS PÚBLICOS Y PERMISOS DE EJECUCIÓN
-- ============================================================

-- ---------- Para la app (usuarios con sesión) ----------
create or replace function public.agentes_del_negocio(p_negocio uuid)
returns table (usuario_id uuid, nombre text, rol text, activo boolean)
language sql stable security invoker set search_path = ''
as $$ select * from privado.agentes_del_negocio(p_negocio) $$;

create or replace function public.tomar_conversacion(p_conversacion bigint)
returns void language sql volatile security invoker set search_path = ''
as $$ select privado.tomar_conversacion(p_conversacion) $$;

create or replace function public.asignar_conversacion(p_conversacion bigint, p_agente uuid)
returns void language sql volatile security invoker set search_path = ''
as $$ select privado.asignar_conversacion(p_conversacion, p_agente) $$;

create or replace function public.cerrar_conversacion(p_conversacion bigint)
returns void language sql volatile security invoker set search_path = ''
as $$ select privado.cerrar_conversacion(p_conversacion) $$;

create or replace function public.reabrir_conversacion(p_conversacion bigint)
returns void language sql volatile security invoker set search_path = ''
as $$ select privado.reabrir_conversacion(p_conversacion) $$;

create or replace function public.marcar_leida(p_conversacion bigint)
returns void language sql volatile security invoker set search_path = ''
as $$ select privado.marcar_leida(p_conversacion) $$;

create or replace function public.preparar_envio(p_conversacion bigint, p_texto text, p_clave uuid)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select privado.preparar_envio(p_conversacion, p_texto, p_clave) $$;

create or replace function public.reintentar_envio(p_mensaje bigint)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select privado.reintentar_envio(p_mensaje) $$;

create or replace function public.datos_para_leer(p_conversacion bigint)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select privado.datos_para_leer(p_conversacion) $$;

create or replace function public.reporte_conversaciones(p_negocio uuid, p_mes date, p_zona text)
returns table (dia date, plataforma text, nuevas integer, cerradas integer)
language sql stable security invoker set search_path = ''
as $$ select * from privado.reporte_conversaciones(p_negocio, p_mes, p_zona) $$;

create or replace function public.reporte_agentes(p_negocio uuid, p_mes date, p_zona text)
returns table (agente_id uuid, nombre text, atendidas integer, enviados integer, primera_respuesta_seg numeric)
language sql stable security invoker set search_path = ''
as $$ select * from privado.reporte_agentes(p_negocio, p_mes, p_zona) $$;

create or replace function public.reporte_oportunidades(p_negocio uuid, p_mes date, p_zona text)
returns jsonb language sql stable security invoker set search_path = ''
as $$ select privado.reporte_oportunidades(p_negocio, p_mes, p_zona) $$;

create or replace function public.datos_guia(p_negocio uuid)
returns jsonb language sql stable security invoker set search_path = ''
as $$ select privado.datos_guia(p_negocio) $$;

create or replace function public.estado_integracion(p_negocio uuid)
returns jsonb language sql stable security invoker set search_path = ''
as $$ select privado.estado_integracion(p_negocio) $$;

create or replace function public.activar_demo(p_negocio uuid)
returns void language sql volatile security invoker set search_path = ''
as $$ select privado.activar_demo(p_negocio) $$;

create or replace function public.simular_mensaje_demo(p_negocio uuid, p_conversacion bigint default null, p_texto text default null)
returns bigint language sql volatile security invoker set search_path = ''
as $$ select privado.simular_mensaje_demo(p_negocio, p_conversacion, p_texto) $$;

create or replace function public.borrar_demo(p_negocio uuid)
returns void language sql volatile security invoker set search_path = ''
as $$ select privado.borrar_demo(p_negocio) $$;

-- ---------- Solo para el servidor (service_role) ----------
create or replace function public.zernio_resolver_negocio(p_external_id text, p_cuenta text)
returns uuid language sql stable security invoker set search_path = ''
as $$ select privado.zernio_resolver_negocio(p_external_id, p_cuenta) $$;

create or replace function public.zernio_mensaje_entrante(p jsonb)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select privado.zernio_mensaje_entrante(p) $$;

create or replace function public.zernio_mensaje_saliente(p jsonb)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select privado.zernio_mensaje_saliente(p) $$;

create or replace function public.zernio_conversacion_iniciada(p jsonb)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select privado.zernio_conversacion_iniciada(p) $$;

create or replace function public.zernio_cuenta_estado(p_negocio uuid, p_cuenta text, p_plataforma text, p_nombre text, p_conectada boolean)
returns void language sql volatile security invoker set search_path = ''
as $$ select privado.zernio_cuenta_estado(p_negocio, p_cuenta, p_plataforma, p_nombre, p_conectada) $$;

create or replace function public.zernio_avisar_cuenta_con_falla(p_negocio uuid, p_cuenta text, p_detalle text)
returns void language sql volatile security invoker set search_path = ''
as $$ select privado.zernio_avisar_cuenta_con_falla(p_negocio, p_cuenta, p_detalle) $$;

create or replace function public.zernio_guardar_integracion(p_negocio uuid, p_datos jsonb)
returns void language sql volatile security invoker set search_path = ''
as $$ select privado.zernio_guardar_integracion(p_negocio, p_datos) $$;

create or replace function public.zernio_negocios_conectados()
returns table (negocio_id uuid, zernio_profile_id text, sincronizado_hasta text)
language sql stable security invoker set search_path = ''
as $$ select * from privado.zernio_negocios_conectados() $$;

create or replace function public.zernio_registrar_evento(p_id text, p_tipo text, p_negocio uuid, p_datos jsonb)
returns boolean language sql volatile security invoker set search_path = ''
as $$ select privado.zernio_registrar_evento(p_id, p_tipo, p_negocio, p_datos) $$;

create or replace function public.zernio_evento_procesado(p_id text, p_error text default null)
returns void language sql volatile security invoker set search_path = ''
as $$ select privado.zernio_evento_procesado(p_id, p_error) $$;

create or replace function public.zernio_eventos_pendientes()
returns table (id_evento text, tipo text, datos jsonb)
language sql stable security invoker set search_path = ''
as $$ select * from privado.zernio_eventos_pendientes() $$;

create or replace function public.zernio_confirmar_envio(p_mensaje bigint, p_zernio_id text, p_estado text default 'enviado')
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select privado.zernio_confirmar_envio(p_mensaje, p_zernio_id, p_estado) $$;

create or replace function public.zernio_fallar_envio(p_mensaje bigint, p_error text)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select privado.zernio_fallar_envio(p_mensaje, p_error) $$;

create or replace function public.zernio_respuesta_demo(p_conversacion bigint)
returns void language sql volatile security invoker set search_path = ''
as $$ select privado.zernio_respuesta_demo(p_conversacion) $$;


-- ---------- Permisos ----------
-- Por defecto Postgres deja que cualquiera ejecute funciones: lo cerramos todo
-- y abrimos solo lo necesario.
revoke execute on all functions in schema privado from public, anon, authenticated;

-- La migración de la plantilla dio estos permisos; el revoke de arriba no los quita
-- a `authenticated`, pero los repetimos para que quede claro qué puede usar la app.
grant execute on function
  privado.negocios_del_usuario(),
  privado.negocios_con_permiso(text),
  privado.rol_en(uuid),
  privado.es_miembro(uuid),
  privado.tiene_permiso(uuid, text),
  privado.listar_equipo(uuid),
  privado.invitar_miembro(uuid, text, text),
  privado.aceptar_invitacion(uuid),
  privado.aceptar_invitaciones_pendientes(),
  privado.rechazar_invitacion(uuid),
  privado.mis_invitaciones(),
  privado.cancelar_invitacion(uuid),
  privado.cambiar_rol_miembro(bigint, text),
  privado.cambiar_estado_miembro(bigint, boolean),
  privado.crear_negocio(text),
  -- de esta app
  privado.agentes_del_negocio(uuid),
  privado.tomar_conversacion(bigint),
  privado.asignar_conversacion(bigint, uuid),
  privado.cerrar_conversacion(bigint),
  privado.reabrir_conversacion(bigint),
  privado.marcar_leida(bigint),
  privado.preparar_envio(bigint, text, uuid),
  privado.reintentar_envio(bigint),
  privado.datos_para_leer(bigint),
  privado.reporte_conversaciones(uuid, date, text),
  privado.reporte_agentes(uuid, date, text),
  privado.reporte_oportunidades(uuid, date, text),
  privado.datos_guia(uuid),
  privado.estado_integracion(uuid),
  privado.activar_demo(uuid),
  privado.simular_mensaje_demo(uuid, bigint, text),
  privado.borrar_demo(uuid)
to authenticated;

revoke execute on function
  public.agentes_del_negocio(uuid),
  public.tomar_conversacion(bigint),
  public.asignar_conversacion(bigint, uuid),
  public.cerrar_conversacion(bigint),
  public.reabrir_conversacion(bigint),
  public.marcar_leida(bigint),
  public.preparar_envio(bigint, text, uuid),
  public.reintentar_envio(bigint),
  public.datos_para_leer(bigint),
  public.reporte_conversaciones(uuid, date, text),
  public.reporte_agentes(uuid, date, text),
  public.reporte_oportunidades(uuid, date, text),
  public.datos_guia(uuid),
  public.estado_integracion(uuid),
  public.activar_demo(uuid),
  public.simular_mensaje_demo(uuid, bigint, text),
  public.borrar_demo(uuid)
from public, anon;

grant execute on function
  public.agentes_del_negocio(uuid),
  public.tomar_conversacion(bigint),
  public.asignar_conversacion(bigint, uuid),
  public.cerrar_conversacion(bigint),
  public.reabrir_conversacion(bigint),
  public.marcar_leida(bigint),
  public.preparar_envio(bigint, text, uuid),
  public.reintentar_envio(bigint),
  public.datos_para_leer(bigint),
  public.reporte_conversaciones(uuid, date, text),
  public.reporte_agentes(uuid, date, text),
  public.reporte_oportunidades(uuid, date, text),
  public.datos_guia(uuid),
  public.estado_integracion(uuid),
  public.activar_demo(uuid),
  public.simular_mensaje_demo(uuid, bigint, text),
  public.borrar_demo(uuid)
to authenticated;

-- Funciones de Zernio: SOLO el servidor.
revoke execute on function
  public.zernio_resolver_negocio(text, text),
  public.zernio_mensaje_entrante(jsonb),
  public.zernio_mensaje_saliente(jsonb),
  public.zernio_conversacion_iniciada(jsonb),
  public.zernio_cuenta_estado(uuid, text, text, text, boolean),
  public.zernio_avisar_cuenta_con_falla(uuid, text, text),
  public.zernio_guardar_integracion(uuid, jsonb),
  public.zernio_negocios_conectados(),
  public.zernio_registrar_evento(text, text, uuid, jsonb),
  public.zernio_evento_procesado(text, text),
  public.zernio_eventos_pendientes(),
  public.zernio_confirmar_envio(bigint, text, text),
  public.zernio_fallar_envio(bigint, text),
  public.zernio_respuesta_demo(bigint)
from public, anon, authenticated;

grant usage on schema privado to service_role;
grant execute on all functions in schema privado to service_role;
grant execute on function
  public.zernio_resolver_negocio(text, text),
  public.zernio_mensaje_entrante(jsonb),
  public.zernio_mensaje_saliente(jsonb),
  public.zernio_conversacion_iniciada(jsonb),
  public.zernio_cuenta_estado(uuid, text, text, text, boolean),
  public.zernio_avisar_cuenta_con_falla(uuid, text, text),
  public.zernio_guardar_integracion(uuid, jsonb),
  public.zernio_negocios_conectados(),
  public.zernio_registrar_evento(text, text, uuid, jsonb),
  public.zernio_evento_procesado(text, text),
  public.zernio_eventos_pendientes(),
  public.zernio_confirmar_envio(bigint, text, text),
  public.zernio_fallar_envio(bigint, text),
  public.zernio_respuesta_demo(bigint)
to service_role;

-- ---------- Tablas: acceso para el servidor ----------
-- Las tablas nuevas no se exponen solas. Las funciones del servidor (llave de
-- servicio) leen y escriben estas tablas; el navegador nunca usa esa llave.
grant select, insert, update, delete on
  public.integracion_zernio,
  public.canales,
  public.contactos,
  public.contacto_identidades,
  public.conversaciones,
  public.mensajes,
  public.oportunidades,
  public.respuestas_rapidas,
  public.eventos_zernio
to service_role;
grant select on public.negocios, public.miembros, public.perfiles to service_role;
grant select, insert, delete on public.notificaciones to service_role;
