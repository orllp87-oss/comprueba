-- ============================================================
--  Conexiones · Lo propio de Tratto
-- ============================================================
--  La migración anterior trae el módulo común. Aquí Tratto define:
--    • su nombre para los avisos ("tratto");
--    • los eventos que avisa: contacto.creado, contacto.actualizado,
--      conversacion.nueva, mensaje.recibido, oportunidad.creada,
--      oportunidad.ganada y oportunidad.perdida;
--    • cómo reconoce a un contacto que llega de otra app (teléfono o correo);
--    • quién ve la actividad de otras apps (quien puede ver al contacto);
--    • el envío de mensajes pedido por otra app a través de la API.
-- ============================================================

create or replace function privado.nombre_app()
returns text language sql immutable set search_path = ''
as $$ select 'tratto' $$;

-- Datos de un contacto en el formato común a todas las apps.
create or replace function privado.contacto_estandar(p_contacto bigint)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'id', c.id, 'nombre', c.nombre, 'telefono', c.telefono, 'email', c.email,
    'canales', coalesce((
      select jsonb_agg(jsonb_build_object('plataforma', i.plataforma, 'usuario', i.usuario) order by i.id)
      from public.contacto_identidades i where i.contacto_id = c.id
    ), '[]'::jsonb)
  )
  from public.contactos c where c.id = p_contacto
$$;

-- ------------------------------------------------------------
-- Eventos que Tratto avisa a otras apps
-- ------------------------------------------------------------
create or replace function privado.avisar_contacto()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform privado.emitir_evento(new.negocio_id, 'contacto.creado', jsonb_build_object('contacto', privado.contacto_estandar(new.id)));
  elsif (new.nombre, new.telefono, new.email) is distinct from (old.nombre, old.telefono, old.email) then
    perform privado.emitir_evento(new.negocio_id, 'contacto.actualizado', jsonb_build_object('contacto', privado.contacto_estandar(new.id)));
  end if;
  return null;
end;
$$;
create trigger contactos_avisar after insert or update on public.contactos
  for each row execute function privado.avisar_contacto();

create or replace function privado.avisar_conversacion()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  perform privado.emitir_evento(new.negocio_id, 'conversacion.nueva', jsonb_build_object(
    'contacto', privado.contacto_estandar(new.contacto_id),
    'conversacion_id', new.id, 'canal', new.plataforma,
    'titulo', 'Conversación nueva por ' || initcap(new.plataforma)
  ));
  return null;
end;
$$;
create trigger conversaciones_avisar after insert on public.conversaciones
  for each row execute function privado.avisar_conversacion();

create or replace function privado.avisar_mensaje()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_c public.conversaciones%rowtype;
begin
  if new.direccion <> 'entrante' then
    return null;
  end if;
  select * into v_c from public.conversaciones c where c.id = new.conversacion_id;
  perform privado.emitir_evento(new.negocio_id, 'mensaje.recibido', jsonb_build_object(
    'contacto', privado.contacto_estandar(v_c.contacto_id),
    'conversacion_id', new.conversacion_id, 'mensaje_id', new.id, 'canal', v_c.plataforma,
    'texto', new.texto, 'fecha', new.creado_en,
    'titulo', 'Mensaje nuevo', 'detalle', privado.vista_previa(new.texto, new.adjuntos)
  ));
  return null;
end;
$$;
create trigger mensajes_avisar after insert on public.mensajes
  for each row execute function privado.avisar_mensaje();

create or replace function privado.avisar_oportunidad()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_tipo text;
begin
  if tg_op = 'INSERT' then
    v_tipo := 'oportunidad.creada';
  elsif new.etapa is distinct from old.etapa and new.etapa in ('ganada', 'perdida') then
    v_tipo := 'oportunidad.' || new.etapa;
  else
    return null;
  end if;
  perform privado.emitir_evento(new.negocio_id, v_tipo, jsonb_build_object(
    'contacto', privado.contacto_estandar(new.contacto_id),
    'oportunidad_id', new.id, 'etapa', new.etapa,
    'monto', coalesce(new.monto_final, new.monto_estimado),
    'titulo', case v_tipo when 'oportunidad.ganada' then 'Venta ganada: ' when 'oportunidad.perdida' then 'Venta perdida: ' else 'Oportunidad nueva: ' end || new.titulo,
    'detalle', case when new.etapa = 'perdida' then new.motivo_perdida else new.proxima_accion end
  ));
  return null;
end;
$$;
create trigger oportunidades_avisar after insert or update on public.oportunidades
  for each row execute function privado.avisar_oportunidad();

-- ------------------------------------------------------------
-- Contacto que llega de otra app: se busca por teléfono o correo; si no existe, se crea
-- ------------------------------------------------------------
create or replace function privado.conexion_vincular_contacto(p_negocio uuid, p_nombre text, p_telefono text, p_email text)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_tel   text := privado.telefono_normal(p_telefono);
  v_email text := nullif(lower(trim(coalesce(p_email, ''))), '');
  v_id    bigint;
begin
  if v_tel is null and v_email is null then
    return null;
  end if;
  -- Dos avisos del mismo cliente a la vez no deben crear dos contactos
  perform pg_advisory_xact_lock(hashtextextended(p_negocio::text || '|contacto|' || coalesce(v_tel, v_email), 0));

  if v_tel is not null then
    select c.id into v_id from public.contactos c
    where c.negocio_id = p_negocio and privado.telefono_normal(c.telefono) = v_tel
    order by c.id limit 1;
    if v_id is null then
      select i.contacto_id into v_id from public.contacto_identidades i
      where i.negocio_id = p_negocio and i.plataforma = 'whatsapp' and i.id_en_plataforma = v_tel
      limit 1;
    end if;
  end if;
  if v_id is null and v_email is not null then
    select c.id into v_id from public.contactos c
    where c.negocio_id = p_negocio and lower(c.email) = v_email
    order by c.id limit 1;
  end if;

  if v_id is null then
    insert into public.contactos (negocio_id, nombre, telefono, email)
    values (p_negocio, left(coalesce(nullif(trim(coalesce(p_nombre, '')), ''), 'Contacto sin nombre'), 200),
            case when v_tel is not null then '+' || v_tel end, left(v_email, 254))
    returning id into v_id;
  else
    -- Se completa lo que faltaba, sin pisar lo que ya había
    update public.contactos c
       set telefono = coalesce(c.telefono, case when v_tel is not null then '+' || v_tel end),
           email = coalesce(c.email, left(v_email, 254))
     where c.id = v_id and (c.telefono is null or c.email is null);
  end if;
  return v_id;
end;
$$;

-- Si el contacto se borra o se une con otro, la actividad se conserva sin contacto
alter table public.actividad_externa
  add constraint actividad_externa_contacto_fk foreign key (contacto_id) references public.contactos (id) on delete set null;

-- Quien puede ver al contacto, ve lo que otras apps avisaron de él (y el Dueño, todo).
-- Reemplaza la regla base por una sola, que es más rápida que tener dos.
drop policy "Ver la actividad de otras apps" on public.actividad_externa;
create policy "Ver la actividad de mis contactos" on public.actividad_externa for select to authenticated
  using (
    negocio_id in (select privado.negocios_con_permiso('conexiones.gestionar'))
    or (
      negocio_id in (select privado.negocios_con_permiso('conversaciones.ver'))
      and exists (select 1 from public.contactos c where c.id = actividad_externa.contacto_id)
    )
  );

-- Al llegar un aviso de un contacto con una conversación abierta, se avisa a su agente
create or replace function privado.conexion_al_recibir(p_actividad bigint)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_a public.actividad_externa%rowtype;
  v_c public.conversaciones%rowtype;
begin
  select * into v_a from public.actividad_externa a where a.id = p_actividad;
  if v_a.contacto_id is null then
    return;
  end if;
  select * into v_c from public.conversaciones c
  where c.contacto_id = v_a.contacto_id and c.estado = 'abierta' and c.agente_id is not null
  order by c.ultimo_mensaje_en desc nulls last limit 1;
  if found then
    perform privado.avisar(v_c.agente_id, v_a.negocio_id, v_a.titulo, v_a.detalle, '/conversaciones/' || v_c.id);
  end if;
end;
$$;

-- Al unir dos contactos, la actividad del duplicado pasa al principal
create or replace function privado.actividad_al_unir()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  -- unir_contactos() mueve primero las conversaciones: la actividad sigue al contacto de la primera que se movió
  update public.actividad_externa a set contacto_id = new.contacto_id
   where a.contacto_id = old.contacto_id and new.contacto_id is distinct from old.contacto_id;
  return null;
end;
$$;
create trigger conversaciones_actividad_al_unir after update of contacto_id on public.conversaciones
  for each row execute function privado.actividad_al_unir();

-- ------------------------------------------------------------
-- API: otra app pide enviarle un mensaje a un contacto
-- ------------------------------------------------------------
-- Usa la conversación abierta más reciente del contacto y respeta la ventana de
-- cada red (igual que el chat). p_clave evita que el mensaje salga dos veces.
create or replace function privado.zernio_preparar_envio_api(p_negocio uuid, p_contacto bigint, p_texto text, p_clave uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_c       public.conversaciones%rowtype;
  v_texto   text := trim(coalesce(p_texto, ''));
  v_mensaje bigint;
begin
  if p_clave is null then
    raise exception 'Falta la clave del envío (cabecera Idempotency-Key).';
  end if;
  select m.id into v_mensaje from public.mensajes m where m.idempotency_key = p_clave and m.negocio_id = p_negocio;
  if found then
    return privado.datos_de_envio(v_mensaje, true);
  end if;
  if char_length(v_texto) not between 1 and 4000 then
    raise exception 'Escribe un mensaje de 1 a 4000 caracteres.';
  end if;

  select * into v_c from public.conversaciones c
  where c.negocio_id = p_negocio and c.contacto_id = p_contacto and c.estado = 'abierta'
  order by c.ultimo_entrante_en desc nulls last limit 1
  for update;
  if not found then
    raise exception 'Ese contacto no tiene una conversación abierta. Solo se le puede escribir después de que él escriba.'
      using errcode = 'P0001', hint = 'sin_conversacion';
  end if;
  perform privado.exigir_ventana(v_c);

  insert into public.mensajes (negocio_id, conversacion_id, direccion, texto, estado, idempotency_key, intentos)
  values (p_negocio, v_c.id, 'saliente', v_texto, 'enviando', p_clave, 1)
  returning id into v_mensaje;

  update public.conversaciones
     set ultimo_mensaje_en = now(), ultimo_texto = privado.vista_previa(v_texto, '[]'::jsonb)
   where id = v_c.id;
  return privado.datos_de_envio(v_mensaje, false);
end;
$$;

create or replace function public.zernio_preparar_envio_api(p_negocio uuid, p_contacto bigint, p_texto text, p_clave uuid)
returns jsonb language sql security invoker set search_path = ''
as $$ select privado.zernio_preparar_envio_api(p_negocio, p_contacto, p_texto, p_clave) $$;

create or replace function public.conexion_vincular_contacto(p_negocio uuid, p_nombre text, p_telefono text, p_email text)
returns bigint language sql security invoker set search_path = ''
as $$ select privado.conexion_vincular_contacto(p_negocio, p_nombre, p_telefono, p_email) $$;

revoke execute on function
  privado.contacto_estandar(bigint), privado.avisar_contacto(), privado.avisar_conversacion(), privado.avisar_mensaje(),
  privado.avisar_oportunidad(), privado.actividad_al_unir(), privado.zernio_preparar_envio_api(uuid, bigint, text, uuid)
from public, anon, authenticated;
revoke execute on function
  public.zernio_preparar_envio_api(uuid, bigint, text, uuid), public.conexion_vincular_contacto(uuid, text, text, text)
from public, anon, authenticated;
grant execute on all functions in schema privado to service_role;
grant execute on function
  public.zernio_preparar_envio_api(uuid, bigint, text, uuid), public.conexion_vincular_contacto(uuid, text, text, text)
to service_role;
