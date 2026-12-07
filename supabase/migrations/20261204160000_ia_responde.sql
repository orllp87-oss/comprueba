-- ============================================================
--  Trattovia · La IA responde sola a los clientes
-- ============================================================
--  Cómo funciona:
--   • El Dueño enciende la IA y le escribe sus instrucciones (qué vende el
--     negocio, precios, horarios, tono) en la pantalla "Asistente IA".
--   • Con la IA encendida, cada mensaje nuevo de un cliente recibe una
--     respuesta automática (la envía el servidor: funciones zernio-webhook,
--     zernio-respaldo e ia-responder).
--   • Cualquier persona que atiende la conversación puede pulsar "Detener IA":
--     la IA deja de contestar ESA conversación y queda a cargo de esa persona.
--     Puede reactivarla cuando quiera.
--
--  La llave de la IA vive en los secrets de Supabase, nunca en el navegador.
-- ============================================================

-- ------------------------------------------------------------
-- 1) Ajustes de la IA de cada negocio
-- ------------------------------------------------------------
create table public.ajustes_ia (
  negocio_id      uuid primary key references public.negocios (id) on delete cascade,
  -- ¿La IA responde sola a los clientes?
  activa          boolean not null default false,
  -- Lo que la IA debe saber del negocio (productos, precios, horarios, tono)
  instrucciones   text not null default '' check (char_length(instrucciones) <= 8000),
  -- Último problema al responder (por ejemplo, falta la llave). Se muestra al Dueño.
  ultimo_error    text,
  ultimo_error_en timestamptz,
  actualizado_en  timestamptz not null default now()
);

alter table public.ajustes_ia enable row level security;

-- Todo el equipo puede saber si la IA está encendida (para mostrar "Detener IA").
create policy "Ver ajustes de IA de mi negocio" on public.ajustes_ia for select to authenticated
  using (negocio_id in (select privado.negocios_con_permiso('conversaciones.ver')));
-- Solo quien administra el negocio (el Dueño) los cambia.
create policy "Crear ajustes de IA" on public.ajustes_ia for insert to authenticated
  with check (negocio_id in (select privado.negocios_con_permiso('negocio.editar')));
create policy "Editar ajustes de IA" on public.ajustes_ia for update to authenticated
  using (negocio_id in (select privado.negocios_con_permiso('negocio.editar')))
  with check (negocio_id in (select privado.negocios_con_permiso('negocio.editar')));

revoke all on public.ajustes_ia from anon, authenticated;
grant select, insert, update on public.ajustes_ia to authenticated;
grant select, insert, update on public.ajustes_ia to service_role;

-- ------------------------------------------------------------
-- 2) Columnas nuevas
-- ------------------------------------------------------------
-- La IA no contesta las conversaciones donde una persona pidió que pare.
alter table public.conversaciones add column ia_pausada boolean not null default false;
-- Mensajes que escribió la IA (en el chat se muestran con la etiqueta "IA").
alter table public.mensajes add column es_ia boolean not null default false;

-- ------------------------------------------------------------
-- 3) Detener o reactivar la IA en una conversación
-- ------------------------------------------------------------
-- Al detenerla, la conversación queda a cargo de quien lo pide (si no tenía agente).
create or replace function privado.pausar_ia(p_conversacion bigint, p_pausar boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_c public.conversaciones%rowtype := privado.conversacion_con_acceso(p_conversacion);
begin
  update public.conversaciones
     set ia_pausada = coalesce(p_pausar, true),
         agente_id  = case when coalesce(p_pausar, true) then coalesce(agente_id, (select auth.uid())) else agente_id end
   where id = v_c.id;
end;
$$;

create or replace function public.pausar_ia(p_conversacion bigint, p_pausar boolean)
returns void language sql security invoker set search_path = ''
as $$ select privado.pausar_ia(p_conversacion, p_pausar) $$;

-- ------------------------------------------------------------
-- 4) Para el servidor: ¿debe responder la IA a este mensaje?
-- ------------------------------------------------------------
-- Devuelve null si no corresponde (IA apagada, conversación pausada o cerrada,
-- el mensaje ya no es el último del cliente, ya se respondió o es antiguo).
-- Si corresponde, devuelve los datos que la IA necesita.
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

-- Guarda la respuesta de la IA como "enviando" (igual que preparar_envio, pero sin
-- persona: no asigna la conversación ni borra los no leídos).
-- Vuelve a comprobar que todavía corresponde responder; si no, devuelve null.
create or replace function privado.zernio_preparar_envio_ia(p_conversacion bigint, p_mensaje bigint, p_texto text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_c       public.conversaciones%rowtype;
  v_texto   text := left(trim(coalesce(p_texto, '')), 4000);
  v_mensaje bigint;
begin
  -- Se bloquea la conversación: dos respuestas a la vez no pueden pasar las dos
  select * into v_c from public.conversaciones c where c.id = p_conversacion for update;
  if not found or v_texto = '' or privado.zernio_ia_contexto(p_conversacion, p_mensaje) is null then
    return null;
  end if;

  insert into public.mensajes (negocio_id, conversacion_id, direccion, texto, estado, es_ia, idempotency_key, intentos)
  values (v_c.negocio_id, p_conversacion, 'saliente', v_texto, 'enviando', true, gen_random_uuid(), 1)
  returning id into v_mensaje;

  update public.conversaciones
     set ultimo_mensaje_en = now(),
         ultimo_texto = privado.vista_previa(v_texto, '[]'::jsonb)
   where id = p_conversacion;

  return privado.datos_de_envio(v_mensaje, false);
end;
$$;

-- Anota (o limpia, con null) el último problema de la IA para mostrarlo al Dueño.
create or replace function privado.zernio_ia_error(p_negocio uuid, p_error text)
returns void
language sql security definer set search_path = ''
as $$
  update public.ajustes_ia
     set ultimo_error = nullif(left(p_error, 500), ''),
         ultimo_error_en = case when nullif(p_error, '') is null then null else now() end
   where negocio_id = p_negocio
     and ultimo_error is distinct from nullif(left(p_error, 500), '')
$$;

create or replace function public.zernio_ia_contexto(p_conversacion bigint, p_mensaje bigint)
returns jsonb language sql security invoker set search_path = ''
as $$ select privado.zernio_ia_contexto(p_conversacion, p_mensaje) $$;

create or replace function public.zernio_preparar_envio_ia(p_conversacion bigint, p_mensaje bigint, p_texto text)
returns jsonb language sql security invoker set search_path = ''
as $$ select privado.zernio_preparar_envio_ia(p_conversacion, p_mensaje, p_texto) $$;

create or replace function public.zernio_ia_error(p_negocio uuid, p_error text)
returns void language sql security invoker set search_path = ''
as $$ select privado.zernio_ia_error(p_negocio, p_error) $$;

-- ------------------------------------------------------------
-- 5) Permisos de las funciones
-- ------------------------------------------------------------
revoke execute on function
  privado.pausar_ia(bigint, boolean),
  privado.zernio_ia_contexto(bigint, bigint),
  privado.zernio_preparar_envio_ia(bigint, bigint, text),
  privado.zernio_ia_error(uuid, text)
from public, anon, authenticated;

-- La app: solo detener o reactivar la IA
grant execute on function privado.pausar_ia(bigint, boolean) to authenticated;
revoke execute on function public.pausar_ia(bigint, boolean) from public, anon;
grant execute on function public.pausar_ia(bigint, boolean) to authenticated;

-- El resto: SOLO el servidor
revoke execute on function
  public.zernio_ia_contexto(bigint, bigint),
  public.zernio_preparar_envio_ia(bigint, bigint, text),
  public.zernio_ia_error(uuid, text)
from public, anon, authenticated;

grant execute on function
  privado.pausar_ia(bigint, boolean),
  privado.zernio_ia_contexto(bigint, bigint),
  privado.zernio_preparar_envio_ia(bigint, bigint, text),
  privado.zernio_ia_error(uuid, text),
  public.zernio_ia_contexto(bigint, bigint),
  public.zernio_preparar_envio_ia(bigint, bigint, text),
  public.zernio_ia_error(uuid, text)
to service_role;
